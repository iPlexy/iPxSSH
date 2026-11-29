import type { Snippet } from "./api";

interface TermHandle {
  send: (data: string) => void;
  focus: () => void;
}

const terms = new Map<string, TermHandle>();
const listeners = new Map<string, Set<(text: string) => void>>();

export const termBus = {
  register(connId: string, t: TermHandle) {
    terms.set(connId, t);
    return () => {
      if (terms.get(connId) === t) terms.delete(connId);
    };
  },
  get: (connId: string) => terms.get(connId),
  hasListeners: (connId: string) => (listeners.get(connId)?.size ?? 0) > 0,
  emit(connId: string, text: string) {
    listeners.get(connId)?.forEach((fn) => fn(text));
  },
  onOutput(connId: string, fn: (text: string) => void) {
    let set = listeners.get(connId);
    if (!set) listeners.set(connId, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  },
};

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SnippetAbort extends Error {}

// @sleep N = N Sekunden warten, @wait TEXT = warten bis TEXT kommt (max 120s)
export async function runSnippet(
  connId: string,
  s: Snippet,
  signal: AbortSignal,
  onStep?: (i: number, total: number) => void,
) {
  const lines = s.commands.split(/\r?\n/).filter((l) => l.trim() !== "");
  let buffer = "";
  const unsub = termBus.onOutput(connId, (t) => {
    buffer = (buffer + t.replace(ANSI, "")).slice(-64 * 1024);
  });
  const check = () => {
    if (signal.aborted) throw new SnippetAbort();
  };
  try {
    for (let i = 0; i < lines.length; i++) {
      check();
      onStep?.(i, lines.length);
      const line = lines[i];
      const t = line.trim();
      const term = termBus.get(connId);
      if (!term) throw new Error("Kein Terminal offen");

      const sl = t.match(/^@sleep\s+(\d+(?:[.,]\d+)?)$/i);
      if (sl) {
        const end = Date.now() + parseFloat(sl[1].replace(",", ".")) * 1000;
        while (Date.now() < end) {
          check();
          await sleep(Math.min(100, end - Date.now()));
        }
        continue;
      }
      const wt = t.match(/^@wait\s+(.+)$/i);
      if (wt) {
        const needle = wt[1];
        const end = Date.now() + 120_000;
        while (!buffer.includes(needle)) {
          check();
          if (Date.now() > end) throw new Error(`Zeitüberschreitung beim Warten auf „${needle}“`);
          await sleep(100);
        }
        buffer = buffer.slice(buffer.indexOf(needle) + needle.length);
        continue;
      }

      buffer = "";
      // autoEnter = false: letzte Zeile nur eintippen, nicht abschicken
      const last = i === lines.length - 1;
      term.send(line + (!last || s.autoEnter ? "\r" : ""));
      if (s.delayMs > 0 && i < lines.length - 1) await sleep(s.delayMs);
    }
  } finally {
    unsub();
  }
}
