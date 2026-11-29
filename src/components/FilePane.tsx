import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUp, ChevronDown, ChevronUp, File, Folder, FolderPlus, House, Link2, RefreshCw, Search, X,
} from "lucide-react";

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "preventDefault"> & {
  target: EventTarget | null;
};

function isTypingTarget(el: Element | null): boolean {
  if (!el || el === document.body) return false;
  return !!(el as HTMLElement).closest?.(
    "input, textarea, select, [contenteditable='true'], .xterm, .monaco-editor, .ctx-menu, .dialog",
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  );
}
import { errMsg, type Entry } from "../api";
import { formatDate, formatPerms, formatSize } from "../util";
import { useStore } from "../store";
import { ContextMenu, type MenuItem } from "./ContextMenu";

export interface PaneAdapter {
  kind: "local" | "remote";
  title: string;
  list: (path: string) => Promise<Entry[]>;
  parent: (path: string) => string;
  join: (dir: string, name: string) => string;
  home: () => Promise<string>;
  mkdir: (path: string) => Promise<void>;
}

export interface PaneApi {
  path: string;
  selected: Entry[];
}

type SortKey = "name" | "size" | "modified";

interface Props {
  adapter: PaneAdapter;
  path: string;
  setPath: (p: string) => void;
  refreshKey: number;
  refresh: () => void;
  dropActive: boolean;
  onOpenFile?: (e: Entry) => void;
  // leere Auswahl = Hintergrund
  menuFor: (sel: Entry[], ctx: PaneApi) => MenuItem[];
  onKeyAction: (action: "delete" | "rename" | "transfer", sel: Entry[], ctx: PaneApi) => void;
  onInternalDrop: (data: DragPayload) => void;
  toolbarExtra?: (sel: Entry[], ctx: PaneApi) => ReactNode;
  // Tab aktiv und kein Editor offen
  visible: boolean;
  // kriegt Tasten, wenn sonst nichts fokussiert ist
  isActive: boolean;
  onActivate: () => void;
}

export interface DragPayload {
  from: "local" | "remote";
  items: { path: string; isDir: boolean }[];
}

const DRAG_MIME = "application/x-ipx-files";

export const FilePane = forwardRef<HTMLDivElement, Props>(function FilePane(
  { adapter, path, setPath, refreshKey, refresh, dropActive, onOpenFile, menuFor, onKeyAction, onInternalDrop, toolbarExtra, visible, isActive, onActivate },
  ref,
) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "name", asc: true });
  const [pathInput, setPathInput] = useState(path);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showHidden, setShowHidden] = useState(() => useStore.getState().settings.filesShowHidden);

  const [query, setQuery] = useState("");
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPathInput(path);
    setQuery("");
  }, [path]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    adapter
      .list(path)
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
        setError(null);
        setSelected((sel) => new Set([...sel].filter((p) => list.some((e) => e.path === p))));
      })
      .catch((e) => !cancelled && (setError(errMsg(e)), setEntries([])))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [adapter, path, refreshKey]);

  const sorted = useMemo(() => {
    const q = query.toLowerCase();
    const list = entries.filter(
      (e) => (showHidden || q.startsWith(".") || !e.name.startsWith(".")) && (!q || e.name.toLowerCase().includes(q)),
    );
    const dir = sort.asc ? 1 : -1;
    return [...list].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sort.key === "size") return (a.size - b.size) * dir;
      if (sort.key === "modified") return ((a.modified ?? 0) - (b.modified ?? 0)) * dir;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) * dir;
    });
  }, [entries, sort, showHidden, query]);

  // bester Treffer: Name fängt mit Suche an, sonst der erste
  useEffect(() => {
    if (!query) return;
    const q = query.toLowerCase();
    const best = sorted.find((e) => e.name.toLowerCase().startsWith(q)) ?? sorted[0];
    setSelected(best ? new Set([best.path]) : new Set());
    setAnchor(best?.path ?? null);
    if (best) document.getElementById(`${adapter.kind}-${best.path}`)?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const selEntries = sorted.filter((e) => selected.has(e.path));
  const ctx: PaneApi = { path, selected: selEntries };

  const open = useCallback(
    (e: Entry) => {
      if (e.isDir) {
        setSelected(new Set());
        setPath(e.path);
      } else onOpenFile?.(e);
    },
    [onOpenFile, setPath],
  );

  const clickRow = (e: React.MouseEvent, entry: Entry) => {
    if (e.shiftKey && anchor) {
      const a = sorted.findIndex((x) => x.path === anchor);
      const b = sorted.findIndex((x) => x.path === entry.path);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(sorted.slice(lo, hi + 1).map((x) => x.path)));
    } else if (e.ctrlKey) {
      setSelected((s) => {
        const n = new Set(s);
        n.has(entry.path) ? n.delete(entry.path) : n.add(entry.path);
        return n;
      });
      setAnchor(entry.path);
    } else {
      setSelected(new Set([entry.path]));
      setAnchor(entry.path);
    }
  };

  const onKeyDown = (e: KeyLike) => {
    if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;

    // tippen = suchen
    if (e.key === "Escape" && query) {
      e.preventDefault();
      setQuery("");
      return;
    }
    if (e.key === "Backspace" && query) {
      e.preventDefault();
      setQuery((q) => q.slice(0, -1));
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key !== " " || query)) {
      e.preventDefault();
      setQuery((q) => q + e.key);
      return;
    }

    if (e.key === "Backspace") {
      e.preventDefault();
      setPath(adapter.parent(path));
    } else if (e.key === "Enter" && selEntries.length === 1) {
      open(selEntries[0]);
    } else if (e.key === "Delete" && selEntries.length) {
      onKeyAction("delete", selEntries, ctx);
    } else if (e.key === "F2" && selEntries.length === 1) {
      onKeyAction("rename", selEntries, ctx);
    } else if (e.key === "F5") {
      e.preventDefault();
      refresh();
    } else if (e.ctrlKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSelected(new Set(sorted.map((x) => x.path)));
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = sorted.findIndex((x) => x.path === anchor);
      const n = Math.max(0, Math.min(sorted.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      if (sorted[n]) {
        setSelected(new Set([sorted[n].path]));
        setAnchor(sorted[n].path);
        document.getElementById(rowId(sorted[n].path))?.scrollIntoView({ block: "nearest" });
      }
    }
  };

  const rowId = (p: string) => `${adapter.kind}-${p}`;

  const onKeyDownRef = useRef(onKeyDown);
  onKeyDownRef.current = onKeyDown;

  // direkt fokussieren, damit man gleich tippen kann
  useEffect(() => {
    if (!visible || !isActive) return;
    const id = requestAnimationFrame(() => {
      if (!isTypingTarget(document.activeElement)) tableRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [visible, isActive]);

  // Tasten, die sonst nirgends landen (z.B. Fokus auf Button), hierher umleiten
  useEffect(() => {
    if (!visible || !isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey && e.key === "Tab") return;
      const t = e.target as HTMLElement;
      if (t.closest?.(".file-table") || isTypingTarget(t) || document.querySelector(".backdrop")) return;
      if (t.closest?.("button") && (e.key === "Enter" || e.key === " ")) return;
      tableRef.current?.focus({ preventScroll: true });
      onKeyDownRef.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, isActive]);

  const newFolder = async () => {
    const name = await useStore.getState().prompt({ title: "Neuer Ordner", label: "Name", value: "Neuer Ordner", confirmText: "Erstellen" });
    if (!name) return;
    try {
      await adapter.mkdir(adapter.join(path, name));
      refresh();
    } catch (e) {
      useStore.getState().toast("error", errMsg(e));
    }
  };

  const sortBy = (key: SortKey) => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }));
  const SortIcon = ({ k }: { k: SortKey }) =>
    sort.key === k ? (sort.asc ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : null;

  const remote = adapter.kind === "remote";

  return (
    <div
      ref={ref}
      className={`pane ${isActive ? "active-pane" : ""} ${dragOver || dropActive ? "drop-target" : ""}`}
      onMouseDownCapture={onActivate}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_MIME)) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        const raw = e.dataTransfer.getData(DRAG_MIME);
        if (!raw) return;
        const data = JSON.parse(raw) as DragPayload;
        if (data.from !== adapter.kind) onInternalDrop(data);
      }}
    >
      <div className="pane-head">
        <span className="pane-title">{adapter.title}</span>
        <form
          className="pane-path"
          onSubmit={(e) => {
            e.preventDefault();
            setPath(pathInput.trim());
          }}
        >
          <input className="input mono" value={pathInput} onChange={(e) => setPathInput(e.target.value)} onBlur={() => setPathInput(path)} placeholder={remote ? "/" : "Laufwerke"} />
        </form>
      </div>
      <div className="pane-toolbar">
        <button className="icon-btn" title="Übergeordneter Ordner (Rücktaste)" onClick={() => setPath(adapter.parent(path))} disabled={!path || path === "/"}>
          <ArrowUp size={15} />
        </button>
        <button className="icon-btn" title="Home" onClick={() => adapter.home().then(setPath)}>
          <House size={15} />
        </button>
        <button className="icon-btn" title="Aktualisieren (F5)" onClick={refresh}>
          <RefreshCw size={14} className={loading ? "spin" : ""} />
        </button>
        <button className="icon-btn" title="Neuer Ordner" onClick={newFolder} disabled={!path}>
          <FolderPlus size={15} />
        </button>
        {toolbarExtra?.(selEntries, ctx)}
        <div className="spacer" />
        {query && (
          <div className="search-pill" title="Esc zum Zurücksetzen">
            <Search size={12} />
            <span>{query}</span>
            <button
              className="icon-btn"
              onClick={() => {
                setQuery("");
                tableRef.current?.focus();
              }}
            >
              <X size={11} />
            </button>
          </div>
        )}
        <label className="checkbox" style={{ fontSize: 12, marginRight: 8 }}>
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Versteckte
        </label>
        <span className="count">
          {selEntries.length ? `${selEntries.length} / ` : ""}
          {sorted.length} Einträge
        </span>
      </div>

      <div
        ref={tableRef}
        className="file-table"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setSelected(new Set());
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (e.target === e.currentTarget) {
            setSelected(new Set());
            setMenu({ x: e.clientX, y: e.clientY, items: menuFor([], { path, selected: [] }) });
          }
        }}
      >
        <div className={`file-row header ${remote ? "remote" : ""}`}>
          <div onClick={() => sortBy("name")} style={{ display: "flex", alignItems: "center", gap: 4 }}>Name <SortIcon k="name" /></div>
          <div className="num" onClick={() => sortBy("size")}>Größe <SortIcon k="size" /></div>
          {remote && <div>Rechte</div>}
          <div onClick={() => sortBy("modified")}>Geändert <SortIcon k="modified" /></div>
        </div>
        {error && <div className="pane-error">{error}</div>}
        {!error && !loading && sorted.length === 0 && (
          <div className="pane-empty">{query ? `Keine Treffer für „${query}“` : "Ordner ist leer"}</div>
        )}
        {sorted.map((e) => (
          <div
            key={e.path}
            id={rowId(e.path)}
            className={`file-row ${remote ? "remote" : ""} ${selected.has(e.path) ? "selected" : ""}`}
            onMouseDown={(ev) => {
              if (ev.button === 0) clickRow(ev, e);
              else if (ev.button === 2 && !selected.has(e.path)) {
                setSelected(new Set([e.path]));
                setAnchor(e.path);
              }
            }}
            onDoubleClick={() => open(e)}
            onContextMenu={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const sel = selected.has(e.path) ? selEntries : [e];
              setMenu({ x: ev.clientX, y: ev.clientY, items: menuFor(sel, { path, selected: sel }) });
            }}
            draggable
            onDragStart={(ev) => {
              const sel = selected.has(e.path) ? selEntries : [e];
              const payload: DragPayload = { from: adapter.kind, items: sel.map((x) => ({ path: x.path, isDir: x.isDir })) };
              ev.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
              ev.dataTransfer.effectAllowed = "copy";
            }}
          >
            <div className="fname">
              {e.isDir ? <Folder size={15} className="dir-icon" fill="currentColor" fillOpacity={0.18} /> : e.isLink ? <Link2 size={15} className="link-icon" /> : <File size={15} className="file-icon" />}
              <span>
                <Highlight text={e.name} query={query} />
              </span>
            </div>
            <div className="num">{e.isDir ? "" : formatSize(e.size)}</div>
            {remote && <div className="perm">{formatPerms(e.permissions)}</div>}
            <div className="date">{formatDate(e.modified)}</div>
          </div>
        ))}
      </div>

      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
});
