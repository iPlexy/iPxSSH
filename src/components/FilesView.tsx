import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowDownToLine, ArrowUpFromLine, Check, Copy, FilePlus, FolderOpen, FolderPlus, Pencil,
  RefreshCw, SquarePen, Trash2, X, AlertCircle,
} from "lucide-react";
import { api, errMsg, type Entry, type Progress } from "../api";
import { useStore } from "../store";
import { formatSize, localJoin, localParent, remoteJoin, remoteParent } from "../util";
import { FilePane, type DragPayload, type PaneAdapter } from "./FilePane";
import type { MenuItem } from "./ContextMenu";
import { ErrorBoundary } from "./ErrorBoundary";

const EditorView = lazy(() => import("./EditorView"));

interface Transfer {
  id: number;
  dir: "up" | "down";
  label: string;
  name: string;
  done: number;
  total: number;
  status: "running" | "done" | "error";
  error?: string;
}

let transferId = 0;

export function FilesView({ connId, visible }: { connId: string; visible: boolean }) {
  const toast = useStore((s) => s.toast);
  const [localPath, setLocalPath] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [localKey, setLocalKey] = useState(0);
  const [remoteKey, setRemoteKey] = useState(0);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [osDrop, setOsDrop] = useState(false);
  const [activePane, setActivePane] = useState<"local" | "remote">("remote");
  const remotePaneRef = useRef<HTMLDivElement>(null);
  const remotePathRef = useRef(remotePath);
  remotePathRef.current = remotePath;
  const localPathRef = useRef(localPath);
  localPathRef.current = localPath;

  const refreshLocal = useCallback(() => setLocalKey((k) => k + 1), []);
  const refreshRemote = useCallback(() => setRemoteKey((k) => k + 1), []);
  const closeEditor = useCallback(() => {
    setEditing(null);
    refreshRemote();
  }, [refreshRemote]);

  const localAdapter = useMemo<PaneAdapter>(
    () => ({
      kind: "local",
      title: "Lokal",
      list: async (p) =>
        p
          ? api.localList(p)
          : (await api.localDrives()).map((d) => ({
              name: d, path: d, isDir: true, isLink: false, size: 0, modified: null, permissions: null,
            })),
      parent: localParent,
      join: localJoin,
      home: api.localHome,
      mkdir: api.localMkdir,
    }),
    [],
  );

  const remoteAdapter = useMemo<PaneAdapter>(
    () => ({
      kind: "remote",
      title: "Remote",
      list: (p) => api.sftpList(connId, p || "/"),
      parent: remoteParent,
      join: remoteJoin,
      home: () => api.sftpHome(connId),
      mkdir: (p) => api.sftpMkdir(connId, p),
    }),
    [connId],
  );

  useEffect(() => {
    api.localHome().then(setLocalPath).catch(() => setLocalPath(""));
    api.sftpHome(connId).then(setRemotePath).catch((e) => {
      setRemotePath("/");
      toast("error", `SFTP: ${errMsg(e)}`);
    });
  }, [connId, toast]);

  const runTransfer = useCallback(
    async (dir: "up" | "down", label: string, start: (ch: Channel<Progress>) => Promise<void>) => {
      const id = ++transferId;
      const fresh: Transfer = { id, dir, label, name: "", done: 0, total: 0, status: "running" };
      setTransfers((t) => [fresh, ...t].slice(0, 30));
      const patch = (p: Partial<Transfer>) => setTransfers((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));
      const ch = new Channel<Progress>();
      ch.onmessage = (m) => {
        if (m.type === "file") patch({ name: m.name, done: m.done, total: m.total });
      };
      try {
        await start(ch);
        patch({ status: "done" });
        dir === "up" ? refreshRemote() : refreshLocal();
        setTimeout(() => setTransfers((ts) => ts.filter((t) => t.id !== id)), 4000);
      } catch (e) {
        patch({ status: "error", error: errMsg(e) });
        dir === "up" ? refreshRemote() : refreshLocal();
      }
    },
    [refreshLocal, refreshRemote],
  );

  const upload = useCallback(
    (paths: string[], remoteDir: string) => {
      if (!paths.length) return;
      const label = paths.length === 1 ? paths[0].split(/[\\/]/).pop()! : `${paths.length} Elemente`;
      runTransfer("up", label, (ch) => api.sftpUpload(connId, paths, remoteDir, ch));
    },
    [connId, runTransfer],
  );

  const download = useCallback(
    (items: { path: string; isDir: boolean }[], localDir: string) => {
      if (!items.length) return;
      if (!localDir) {
        toast("error", "Bitte zuerst einen lokalen Ordner öffnen.");
        return;
      }
      const label = items.length === 1 ? items[0].path.split("/").pop()! : `${items.length} Elemente`;
      runTransfer("down", label, (ch) => api.sftpDownload(connId, items, localDir, ch));
    },
    [connId, runTransfer, toast],
  );

  useEffect(() => {
    if (!visible) return;
    const hit = (pos: { x: number; y: number }) => {
      const r = remotePaneRef.current?.getBoundingClientRect();
      if (!r) return false;
      const x = pos.x / window.devicePixelRatio;
      const y = pos.y / window.devicePixelRatio;
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    const un = getCurrentWebview().onDragDropEvent((ev) => {
      const p = ev.payload;
      if (p.type === "enter" || p.type === "over") setOsDrop(hit(p.position));
      else if (p.type === "leave") setOsDrop(false);
      else if (p.type === "drop") {
        setOsDrop(false);
        if (hit(p.position) && remotePathRef.current) upload(p.paths, remotePathRef.current);
      }
    });
    return () => {
      setOsDrop(false);
      un.then((f) => f());
    };
  }, [visible, upload]);

  const confirmDelete = async (sel: Entry[]) => {
    if (!useStore.getState().settings.filesConfirmDelete) return true;
    const what = sel.length === 1 ? `„${sel[0].name}“` : `${sel.length} Elemente`;
    const anyDir = sel.some((e) => e.isDir);
    return useStore.getState().confirm({
      title: "Löschen?",
      message: `${what} ${anyDir ? "(inklusive Inhalt) " : ""}wird endgültig gelöscht.`,
      confirmText: "Löschen",
      danger: true,
    });
  };

  const removeRemote = async (sel: Entry[]) => {
    if (!(await confirmDelete(sel))) return;
    for (const e of sel) {
      try {
        await api.sftpRemove(connId, e.path, e.isDir && !e.isLink);
      } catch (err) {
        toast("error", `${e.name}: ${errMsg(err)}`);
      }
    }
    refreshRemote();
  };

  const removeLocal = async (sel: Entry[]) => {
    if (!(await confirmDelete(sel))) return;
    for (const e of sel) {
      try {
        await api.localRemove(e.path, e.isDir && !e.isLink);
      } catch (err) {
        toast("error", `${e.name}: ${errMsg(err)}`);
      }
    }
    refreshLocal();
  };

  const renameRemote = async (e: Entry) => {
    const name = await useStore.getState().prompt({ title: "Umbenennen", value: e.name, confirmText: "Umbenennen" });
    if (!name || name === e.name) return;
    try {
      await api.sftpRename(connId, e.path, remoteJoin(remoteParent(e.path), name));
      refreshRemote();
    } catch (err) {
      toast("error", errMsg(err));
    }
  };

  const newRemoteFile = async (dir: string) => {
    const name = await useStore.getState().prompt({ title: "Neue Datei", label: "Dateiname", value: "neu.txt", confirmText: "Erstellen" });
    if (!name) return;
    const path = remoteJoin(dir, name);
    try {
      await api.sftpWriteText(connId, path, "");
      refreshRemote();
      setEditing(path);
    } catch (err) {
      toast("error", errMsg(err));
    }
  };

  const copyPath = (p: string) => writeText(p).then(() => toast("success", "Pfad kopiert"));

  const remoteMenu = (sel: Entry[], ctx: { path: string }): MenuItem[] => {
    if (!sel.length)
      return [
        { label: "Neue Datei", icon: <FilePlus size={14} />, onClick: () => newRemoteFile(ctx.path) },
        { label: "Neuer Ordner", icon: <FolderPlus size={14} />, onClick: () => newRemoteFolder(ctx.path) },
        { label: "Aktualisieren", icon: <RefreshCw size={14} />, onClick: refreshRemote },
        "sep",
        { label: "Pfad kopieren", icon: <Copy size={14} />, onClick: () => copyPath(ctx.path) },
      ];
    const one = sel.length === 1 ? sel[0] : null;
    return [
      ...(one && !one.isDir ? [{ label: "Bearbeiten", icon: <SquarePen size={14} />, onClick: () => setEditing(one.path) }] : []),
      ...(one && one.isDir ? [{ label: "Öffnen", icon: <FolderOpen size={14} />, onClick: () => setRemotePath(one.path) }] : []),
      { label: "Herunterladen", icon: <ArrowDownToLine size={14} />, onClick: () => download(sel, localPathRef.current) },
      ...(one ? [{ label: "Umbenennen", icon: <Pencil size={14} />, onClick: () => renameRemote(one) }] : []),
      ...(one ? [{ label: "Pfad kopieren", icon: <Copy size={14} />, onClick: () => copyPath(one.path) }] : []),
      "sep",
      { label: "Löschen", icon: <Trash2 size={14} />, danger: true, onClick: () => removeRemote(sel) },
    ];
  };

  const newRemoteFolder = async (dir: string) => {
    const name = await useStore.getState().prompt({ title: "Neuer Ordner", label: "Name", value: "Neuer Ordner", confirmText: "Erstellen" });
    if (!name) return;
    try {
      await api.sftpMkdir(connId, remoteJoin(dir, name));
      refreshRemote();
    } catch (err) {
      toast("error", errMsg(err));
    }
  };

  const localMenu = (sel: Entry[], ctx: { path: string }): MenuItem[] => {
    if (!sel.length)
      return [
        { label: "Aktualisieren", icon: <RefreshCw size={14} />, onClick: refreshLocal },
        ...(ctx.path ? [{ label: "Im Explorer öffnen", icon: <FolderOpen size={14} />, onClick: () => revealItemInDir(ctx.path) }] : []),
      ];
    const one = sel.length === 1 ? sel[0] : null;
    return [
      { label: "Hochladen", icon: <ArrowUpFromLine size={14} />, onClick: () => upload(sel.map((e) => e.path), remotePathRef.current) },
      ...(one ? [{ label: "Im Explorer zeigen", icon: <FolderOpen size={14} />, onClick: () => revealItemInDir(one.path) }] : []),
      ...(one ? [{ label: "Pfad kopieren", icon: <Copy size={14} />, onClick: () => copyPath(one.path) }] : []),
      "sep",
      { label: "Löschen", icon: <Trash2 size={14} />, danger: true, onClick: () => removeLocal(sel) },
    ];
  };

  const onInternalDrop = (target: "local" | "remote") => (d: DragPayload) => {
    if (target === "remote" && d.from === "local") upload(d.items.map((i) => i.path), remotePathRef.current);
    if (target === "local" && d.from === "remote") download(d.items, localPathRef.current);
  };

  return (
    <div className="files" style={{ position: "relative" }}>
      <div className="panes">
        <FilePane
          adapter={localAdapter}
          path={localPath}
          setPath={setLocalPath}
          refreshKey={localKey}
          refresh={refreshLocal}
          dropActive={false}
          visible={visible && !editing}
          isActive={activePane === "local"}
          onActivate={() => setActivePane("local")}
          menuFor={localMenu}
          onInternalDrop={onInternalDrop("local")}
          onKeyAction={(a, sel) => {
            if (a === "delete") removeLocal(sel);
          }}
          toolbarExtra={(sel) => (
            <button
              className="icon-btn"
              title="Auswahl hochladen"
              disabled={!sel.length}
              onClick={() => upload(sel.map((e) => e.path), remotePath)}
            >
              <ArrowUpFromLine size={15} />
            </button>
          )}
        />
        <FilePane
          ref={remotePaneRef}
          adapter={remoteAdapter}
          path={remotePath}
          setPath={setRemotePath}
          refreshKey={remoteKey}
          refresh={refreshRemote}
          dropActive={osDrop}
          visible={visible && !editing}
          isActive={activePane === "remote"}
          onActivate={() => setActivePane("remote")}
          onOpenFile={(e) => setEditing(e.path)}
          menuFor={remoteMenu}
          onInternalDrop={onInternalDrop("remote")}
          onKeyAction={(a, sel) => {
            if (a === "delete") removeRemote(sel);
            if (a === "rename") renameRemote(sel[0]);
          }}
          toolbarExtra={(sel) => (
            <>
              <button className="icon-btn" title="Neue Datei" onClick={() => newRemoteFile(remotePath)} disabled={!remotePath}>
                <FilePlus size={15} />
              </button>
              <button className="icon-btn" title="Auswahl herunterladen" disabled={!sel.length} onClick={() => download(sel, localPath)}>
                <ArrowDownToLine size={15} />
              </button>
            </>
          )}
        />
      </div>

      {transfers.length > 0 && (
        <div className="transfers">
          {transfers.map((t) => {
            const pct = t.total ? Math.round((t.done / t.total) * 100) : t.status === "done" ? 100 : 0;
            return (
              <div key={t.id} className={`transfer ${t.status}`}>
                {t.status === "done" ? (
                  <Check size={15} color="var(--accent)" />
                ) : t.status === "error" ? (
                  <AlertCircle size={15} color="var(--danger)" />
                ) : t.dir === "up" ? (
                  <ArrowUpFromLine size={15} color="var(--text-2)" />
                ) : (
                  <ArrowDownToLine size={15} color="var(--text-2)" />
                )}
                <div className="tname" title={t.error}>
                  {t.label}
                  {t.status === "running" && t.name && t.name !== t.label && <small>{t.name}</small>}
                  {t.status === "error" && <small style={{ color: "var(--danger)" }}>{t.error}</small>}
                </div>
                <div className="bar">
                  <div style={{ width: `${t.status === "error" ? 100 : pct}%` }} />
                </div>
                <div className="tstat">
                  {t.status === "running" ? `${formatSize(t.done)} / ${formatSize(t.total)}` : t.status === "done" ? "Fertig" : "Fehler"}
                </div>
                <button className="icon-btn" title="Ausblenden" onClick={() => setTransfers((ts) => ts.filter((x) => x.id !== t.id))}>
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div style={{ position: "absolute", inset: 0, zIndex: 10 }}>
          <ErrorBoundary label="Editor" onClose={() => setEditing(null)}>
            <Suspense fallback={<div className="overlay-state"><div className="spinner" /></div>}>
              <EditorView connId={connId} path={editing} onClose={closeEditor} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
}
