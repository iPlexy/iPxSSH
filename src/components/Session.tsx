import { useState } from "react";
import { FolderTree, KeyRound, Plug, RotateCw, SquareTerminal } from "lucide-react";
import { useStore, type Tab } from "../store";
import { TerminalView } from "./TerminalView";
import { FilesView } from "./FilesView";
import { ErrorBoundary } from "./ErrorBoundary";
import { SnippetBar } from "./SnippetBar";

export function Session({ tab, active }: { tab: Tab; active: boolean }) {
  const host = useStore((s) => s.hosts.find((h) => h.id === tab.hostId));
  const setView = useStore((s) => s.setView);
  const reconnect = useStore((s) => s.reconnect);
  const closeTab = useStore((s) => s.closeTab);
  const updateTab = useStore((s) => s.updateTab);
  // Dateien erst beim ersten Öffnen mounten, dann drin lassen
  const [filesMounted, setFilesMounted] = useState(false);
  if (tab.view === "files" && !filesMounted && tab.connId) setFilesMounted(true);

  const connected = tab.status === "connected" && tab.connId;

  return (
    <div className="session" style={{ display: active ? "flex" : "none" }}>
      <div className="session-bar">
        <div className="segmented">
          <button className={tab.view === "terminal" ? "active" : ""} onClick={() => setView(tab.id, "terminal")}>
            <SquareTerminal size={14} /> Terminal
          </button>
          <button className={tab.view === "files" ? "active" : ""} onClick={() => setView(tab.id, "files")}>
            <FolderTree size={14} /> Dateien
          </button>
        </div>
        <span className="info">
          {host ? `${host.username}@${host.host}${host.port !== 22 ? ":" + host.port : ""}` : ""}
        </span>
        <div className="spacer" />
        {connected && (
          <button
            className="btn ghost"
            title="Public Key in authorized_keys eintragen"
            onClick={() =>
              useStore.getState().openKeys({ connId: tab.connId!, hostLabel: host ? `${host.username}@${host.host}` : tab.title })
            }
          >
            <KeyRound size={14} /> Key installieren
          </button>
        )}
        <button className="btn ghost" onClick={() => reconnect(tab.id)} title="Neu verbinden">
          <RotateCw size={14} /> Neu verbinden
        </button>
        <button className="btn ghost" onClick={() => closeTab(tab.id)} title="Trennen">
          <Plug size={14} /> Trennen
        </button>
      </div>

      {connected && host && <SnippetBar host={host} tabId={tab.id} connId={tab.connId!} active={active} />}

      <div className="session-body">
        {connected && (
          <>
            <div className="view" style={{ visibility: tab.view === "terminal" ? "visible" : "hidden" }}>
              <TerminalView
                key={tab.epoch}
                connId={tab.connId!}
                visible={active && tab.view === "terminal"}
                onClosed={() => updateTab(tab.id, { status: "closed" })}
              />
            </div>
            {filesMounted && (
              <div className="view" style={{ visibility: tab.view === "files" ? "visible" : "hidden" }}>
                <ErrorBoundary label="Dateibrowser">
                  <FilesView key={tab.epoch} connId={tab.connId!} visible={active && tab.view === "files"} />
                </ErrorBoundary>
              </div>
            )}
          </>
        )}

        {tab.status === "connecting" && (
          <div className="overlay-state">
            <div className="state-card">
              <div className="spinner" />
              <h3>Verbinde mit {tab.title}…</h3>
            </div>
          </div>
        )}
        {(tab.status === "error" || tab.status === "closed") && (
          <div className="overlay-state">
            <div className="state-card">
              <h3>{tab.status === "closed" ? "Sitzung beendet" : "Verbindung fehlgeschlagen"}</h3>
              {tab.error && <p>{tab.error}</p>}
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button className="btn primary" onClick={() => reconnect(tab.id)}>
                  <RotateCw size={14} /> Neu verbinden
                </button>
                <button className="btn" onClick={() => closeTab(tab.id)}>Tab schließen</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
