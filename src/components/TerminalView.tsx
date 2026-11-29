import { useEffect, useRef } from "react";
import { Channel } from "@tauri-apps/api/core";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { api, type ShellEvent } from "../api";
import { b64ToBytes } from "../util";
import { useStore } from "../store";
import { termBus } from "../termBus";
import type { Settings } from "../settings";

const THEME = {
  background: "#0e1013",
  foreground: "#dfe3e8",
  cursor: "#3ddc97",
  cursorAccent: "#0e1013",
  selectionBackground: "#3ddc9740",
  black: "#1b1f24", red: "#f2626b", green: "#3ddc97", yellow: "#f5b84a",
  blue: "#6ab0ff", magenta: "#b18cff", cyan: "#4fd1e8", white: "#c9d1d9",
  brightBlack: "#5c6672", brightRed: "#ff8a91", brightGreen: "#6ff0b7", brightYellow: "#ffd27a",
  brightBlue: "#93c6ff", brightMagenta: "#cbb0ff", brightCyan: "#82e4f5", brightWhite: "#f2f5f8",
};

function termOptions(s: Settings) {
  return {
    fontFamily: s.termFontFamily,
    fontSize: s.termFontSize,
    lineHeight: s.termLineHeight,
    cursorBlink: s.termCursorBlink,
    cursorStyle: s.termCursorStyle,
    scrollback: s.termScrollback,
    theme: { ...THEME, cursor: s.accent, selectionBackground: s.accent + "40" },
  };
}

interface Props {
  connId: string;
  visible: boolean;
  onClosed: () => void;
}

export function TerminalView({ connId, visible, onClosed }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  useEffect(() => {
    const el = ref.current!;
    const term = new Terminal({ ...termOptions(useStore.getState().settings), allowProposedApi: true });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_e, uri) => openUrl(uri)));
    term.open(el);
    termRef.current = term;
    fitRef.current = fit;
    try { fit.fit(); } catch { /* noch nicht sichtbar */ }

    let shellId: string | null = null;
    let disposed = false;

    const channel = new Channel<ShellEvent>();
    const decoder = new TextDecoder();
    channel.onmessage = (ev) => {
      if (ev.type === "data") {
        const bytes = b64ToBytes(ev.data);
        term.write(bytes);
        if (termBus.hasListeners(connId)) termBus.emit(connId, decoder.decode(bytes, { stream: true }));
      }
      else if (ev.type === "exit") term.write(`\r\n\x1b[90m[Prozess beendet: ${ev.code}]\x1b[0m\r\n`);
      else if (ev.type === "closed" && !disposed) onClosedRef.current();
    };

    api
      .openShell(connId, term.cols, term.rows, channel)
      .then((id) => {
        if (disposed) api.closeShell(connId, id).catch(() => {});
        else {
          shellId = id;
          term.focus();
        }
      })
      .catch((e) => term.write(`\x1b[31mShell konnte nicht geöffnet werden: ${e}\x1b[0m\r\n`));

    const send = (data: string) => {
      if (shellId) api.write(connId, shellId, data).catch(() => {});
    };
    const unregister = termBus.register(connId, { send, focus: () => term.focus() });
    const paste = async () => {
      const text = await readText().catch(() => "");
      if (text) term.paste(text);
    };

    const subs = [
      term.onData(send),
      term.onResize(({ cols, rows }) => {
        if (shellId) api.resize(connId, shellId, cols, rows).catch(() => {});
      }),
    ];

    // Strg+C kopiert bei Auswahl, Strg+V / Strg+Shift+V fügt ein
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === "c" && (e.shiftKey || term.hasSelection())) {
        writeText(term.getSelection());
        term.clearSelection();
        return false;
      }
      if (e.ctrlKey && k === "v") {
        // sonst feuert zusätzlich das native paste-Event → doppelt eingefügt
        e.preventDefault();
        paste();
        return false;
      }
      return true;
    });

    subs.push(
      term.onSelectionChange(() => {
        if (useStore.getState().settings.termCopyOnSelect && term.hasSelection()) writeText(term.getSelection());
      }),
    );

    // Rechtsklick: Auswahl kopieren, sonst je nach Einstellung einfügen (wie PuTTY)
    const onContext = (e: MouseEvent) => {
      e.preventDefault();
      if (term.hasSelection()) {
        writeText(term.getSelection());
        term.clearSelection();
      } else if (useStore.getState().settings.termRightClick === "paste") paste();
    };
    el.addEventListener("contextmenu", onContext);

    // Einstellungen live übernehmen
    const unsubSettings = useStore.subscribe((st, prev) => {
      if (st.settings === prev.settings) return;
      term.options = termOptions(st.settings);
      try { fit.fit(); } catch { /* ignore */ }
    });

    const ro = new ResizeObserver(() => {
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        try { fit.fit(); } catch { /* ignore */ }
      }
    });
    ro.observe(el);

    return () => {
      disposed = true;
      unregister();
      unsubSettings();
      ro.disconnect();
      el.removeEventListener("contextmenu", onContext);
      subs.forEach((s) => s.dispose());
      if (shellId) api.closeShell(connId, shellId).catch(() => {});
      term.dispose();
    };
  }, [connId]);

  useEffect(() => {
    if (!visible) return;
    requestAnimationFrame(() => {
      try { fitRef.current?.fit(); } catch { /* ignore */ }
      termRef.current?.focus();
    });
  }, [visible]);

  return (
    <div className="terminal-host">
      <div className="terminal-inner" ref={ref} />
    </div>
  );
}
