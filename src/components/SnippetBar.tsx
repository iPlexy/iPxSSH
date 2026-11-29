import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowLeft, ArrowRight, Copy, Loader2, Pencil, Play, Plus, Square, Trash2, Zap } from "lucide-react";
import { errMsg, type Host, type Snippet } from "../api";
import { useStore } from "../store";
import { runSnippet, SnippetAbort, termBus } from "../termBus";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Modal } from "./Dialogs";

const COLORS = ["", "#3ddc97", "#6ab0ff", "#b18cff", "#f5b84a", "#f2626b", "#4fd1e8", "#ff8ad8"];

const newSnippet = (): Snippet => ({
  id: crypto.randomUUID(),
  label: "",
  color: "",
  commands: "",
  autoEnter: true,
  confirm: false,
  delayMs: 150,
});

async function saveSnippets(host: Host, snippets: Snippet[]) {
  try {
    await useStore.getState().saveHost({ ...host, snippets }, null);
  } catch (e) {
    useStore.getState().toast("error", `Speichern fehlgeschlagen: ${errMsg(e)}`);
  }
}

interface Props {
  host: Host;
  tabId: string;
  connId: string;
  active: boolean;
}

export function SnippetBar({ host, tabId, connId, active }: Props) {
  const snippets = host.snippets ?? [];
  const [editing, setEditing] = useState<Snippet | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [running, setRunning] = useState<{ id: string; step: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const run = useCallback(
    async (s: Snippet) => {
      const st = useStore.getState();
      if (abortRef.current) {
        // läuft schon → abbrechen
        abortRef.current.abort();
        return;
      }
      if (!s.commands.trim()) return setEditing(s);
      if (s.confirm) {
        const ok = await st.confirm({
          title: `„${s.label || "Hotkey"}“ ausführen?`,
          message: s.commands.trim().split(/\r?\n/).slice(0, 8).join(" ⏎ "),
          confirmText: "Ausführen",
        });
        if (!ok) return;
      }
      st.setView(tabId, "terminal");
      const ac = new AbortController();
      abortRef.current = ac;
      setRunning({ id: s.id, step: 0, total: 0 });
      try {
        // Terminal kurz Zeit geben, falls es gerade erst sichtbar wird
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        termBus.get(connId)?.focus();
        await runSnippet(connId, s, ac.signal, (step, total) => setRunning({ id: s.id, step, total }));
      } catch (e) {
        if (e instanceof SnippetAbort) st.toast("info", `„${s.label}“ abgebrochen`);
        else st.toast("error", `${s.label}: ${errMsg(e)}`);
      } finally {
        abortRef.current = null;
        setRunning(null);
        termBus.get(connId)?.focus();
      }
    },
    [connId, tabId],
  );

  // Alt+1…9 im aktiven Tab
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const m = e.code.match(/^(?:Digit|Numpad)([1-9])$/);
      if (!m) return;
      if (document.querySelector(".backdrop")) return;
      const s = snippets[Number(m[1]) - 1];
      if (!s) return;
      e.preventDefault();
      e.stopPropagation();
      run(s);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, snippets, run]);

  // laufenden Ablauf abbrechen, wenn die Verbindung wegfällt
  useEffect(() => () => abortRef.current?.abort(), [connId]);

  const move = (i: number, d: number) => {
    const list = [...snippets];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    saveSnippets(host, list);
  };

  const openMenu = (e: ReactMouseEvent, s: Snippet, i: number) => {
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "Ausführen", icon: <Play size={14} />, onClick: () => run(s) },
        { label: "Bearbeiten", icon: <Pencil size={14} />, onClick: () => setEditing(s) },
        {
          label: "Duplizieren",
          icon: <Copy size={14} />,
          onClick: () => {
            const list = [...snippets];
            list.splice(i + 1, 0, { ...s, id: crypto.randomUUID(), label: `${s.label} (Kopie)` });
            saveSnippets(host, list);
          },
        },
        "sep",
        ...(i > 0 ? [{ label: "Nach links", icon: <ArrowLeft size={14} />, onClick: () => move(i, -1) }] : []),
        ...(i < snippets.length - 1 ? [{ label: "Nach rechts", icon: <ArrowRight size={14} />, onClick: () => move(i, 1) }] : []),
        ...(snippets.length > 1 ? (["sep"] as MenuItem[]) : []),
        {
          label: "Löschen",
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: async () => {
            const ok = await useStore.getState().confirm({
              title: "Hotkey löschen?",
              message: `„${s.label}“ wird entfernt.`,
              confirmText: "Löschen",
              danger: true,
            });
            if (ok) saveSnippets(host, snippets.filter((x) => x.id !== s.id));
          },
        },
      ],
    });
  };

  return (
    <div className="snippet-bar">
      <Zap size={13} className="snippet-bar-icon" />
      <div className="snippet-list">
        {snippets.map((s, i) => {
          const isRunning = running?.id === s.id;
          return (
            <button
              key={s.id}
              className={`snippet ${isRunning ? "running" : ""}`}
              style={s.color ? ({ "--snip": s.color } as CSSProperties) : undefined}
              onClick={() => run(s)}
              onContextMenu={(e) => openMenu(e, s, i)}
              title={`${s.commands.trim()}${i < 9 ? `\n\nAlt+${i + 1}` : ""}\nRechtsklick: bearbeiten`}
              disabled={running !== null && !isRunning}
            >
              {isRunning ? <Loader2 size={12} className="spin" /> : <span className="dot" />}
              <span className="label">{s.label || "Ohne Namen"}</span>
              {isRunning && running!.total > 1 && <span className="kbd">{running!.step + 1}/{running!.total}</span>}
              {isRunning ? <Square size={11} /> : i < 9 && <span className="kbd">{i + 1}</span>}
            </button>
          );
        })}
      </div>
      <button className="snippet add" onClick={() => setEditing(newSnippet())} title="Neuer Hotkey">
        <Plus size={13} /> {snippets.length === 0 && "Hotkey"}
      </button>

      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      {editing && (
        <SnippetDialog
          initial={editing}
          isNew={!snippets.some((s) => s.id === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(s) => {
            const exists = snippets.some((x) => x.id === s.id);
            saveSnippets(host, exists ? snippets.map((x) => (x.id === s.id ? s : x)) : [...snippets, s]);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function SnippetDialog({
  initial,
  isNew,
  onClose,
  onSave,
}: {
  initial: Snippet;
  isNew: boolean;
  onClose: () => void;
  onSave: (s: Snippet) => void;
}) {
  const [s, setS] = useState<Snippet>(initial);
  const set = <K extends keyof Snippet>(k: K, v: Snippet[K]) => setS((p) => ({ ...p, [k]: v }));
  const valid = s.label.trim() && s.commands.trim();

  return (
    <Modal onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSave({ ...s, label: s.label.trim() });
        }}
      >
        <div className="dialog-head">
          <Zap size={18} color="var(--accent)" />
          <h2>{isNew ? "Neuer Hotkey" : "Hotkey bearbeiten"}</h2>
        </div>
        <div className="dialog-body">
          <div className="field">
            <label>Name</label>
            <input className="input" autoFocus value={s.label} onChange={(e) => set("label", e.target.value)} placeholder="z. B. Server neustarten" />
          </div>
          <div className="field">
            <label>Befehle – eine Zeile pro Befehl</label>
            <textarea
              className="input mono snippet-cmds"
              rows={8}
              spellCheck={false}
              value={s.commands}
              onChange={(e) => set("commands", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.ctrlKey && valid) {
                  e.preventDefault();
                  onSave({ ...s, label: s.label.trim() });
                }
              }}
              placeholder={"cd /home/minecraft\nscreen -r lobby\n@wait >\nstop"}
            />
            <span className="hint">
              <code>@sleep 2</code> wartet 2 Sekunden · <code>@wait TEXT</code> wartet, bis TEXT in der Ausgabe auftaucht
            </span>
          </div>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field">
              <label>Pause zwischen Befehlen (ms)</label>
              <input
                className="input mono"
                type="number"
                min={0}
                max={10000}
                step={50}
                value={s.delayMs}
                onChange={(e) => set("delayMs", Math.max(0, Math.min(10000, Number(e.target.value) || 0)))}
              />
            </div>
            <div className="field">
              <label>Farbe</label>
              <div className="colors">
                {COLORS.map((c) => (
                  <button
                    type="button"
                    key={c || "none"}
                    className={`swatch ${c ? "" : "none"} ${s.color === c ? "active" : ""}`}
                    style={c ? { background: c } : undefined}
                    onClick={() => set("color", c)}
                  />
                ))}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className="checkbox">
              <input type="checkbox" checked={s.autoEnter} onChange={(e) => set("autoEnter", e.target.checked)} />
              Letzte Zeile mit Enter abschicken (aus = nur eintippen)
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={s.confirm} onChange={(e) => set("confirm", e.target.checked)} />
              Vor dem Ausführen nachfragen
            </label>
          </div>
        </div>
        <div className="dialog-foot">
          <span className="left" style={{ color: "var(--muted)", fontSize: 12 }}>Strg+Enter speichert</span>
          <button type="button" className="btn ghost" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="btn primary" disabled={!valid}>Speichern</button>
        </div>
      </form>
    </Modal>
  );
}
