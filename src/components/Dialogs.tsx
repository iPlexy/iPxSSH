import { useEffect, useRef, useState, type ReactNode } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, ImagePlus, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { api, errMsg, type AuthMethod, type Host } from "../api";
import { useStore } from "../store";
import { HostAvatar } from "./Sidebar";

const COLORS = ["", "#3ddc97", "#6ab0ff", "#b18cff", "#f5b84a", "#f2626b", "#4fd1e8", "#ff8ad8"];

export function Modal({ children, onClose, wide, className }: { children: ReactNode; onClose: () => void; wide?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // nur der oberste Dialog reagiert auf Esc
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll(".backdrop");
      if (all[all.length - 1] === ref.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div ref={ref} className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${wide ? "wide" : ""} ${className ?? ""}`}>{children}</div>
    </div>
  );
}

const emptyHost = (): Host => ({
  id: "", name: "", group: "", host: "", port: 22, username: "root", auth: "password", keyPath: "", color: "", icon: "", snippets: [],
});

function HostDialog({ initial }: { initial: Host | null }) {
  const hosts = useStore((s) => s.hosts);
  const close = () => useStore.setState({ hostDialog: null });
  const [h, setH] = useState<Host>(initial ? { ...initial } : emptyHost());
  const [secret, setSecret] = useState("");
  const [hasSecret, setHasSecret] = useState(false);
  const [clearSecret, setClearSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = [...new Set(hosts.map((x) => x.group).filter(Boolean))];

  useEffect(() => {
    if (initial) api.hostHasSecret(initial.id).then(setHasSecret).catch(() => {});
  }, [initial]);

  const set = <K extends keyof Host>(k: K, v: Host[K]) => setH((p) => ({ ...p, [k]: v }));

  // user@host:port einfügen geht auch
  const parseHost = () => {
    const m = h.host.trim().match(/^(?:([^@\s]+)@)?([^:\s]+)(?::(\d+))?$/);
    if (!m) return;
    setH((p) => ({
      ...p,
      host: m[2],
      username: m[1] ?? p.username,
      port: m[3] ? Number(m[3]) : p.port,
      name: p.name || m[2],
    }));
  };

  const browseKey = async () => {
    const f = await openFileDialog({ title: "Privaten Schlüssel wählen", multiple: false, directory: false });
    if (typeof f === "string") set("keyPath", f);
  };

  const browseIcon = async () => {
    const f = await openFileDialog({
      title: "Icon wählen",
      multiple: false,
      directory: false,
      filters: [{ name: "Bilder", extensions: ["png", "jpg", "jpeg", "svg", "webp", "gif", "ico"] }],
    });
    if (typeof f !== "string") return;
    try {
      set("icon", await api.iconFromFile(f));
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const save = async (connect: boolean) => {
    if (!h.host.trim() || !h.username.trim()) {
      setError("Host und Benutzer sind erforderlich.");
      return;
    }
    if (h.auth === "key" && !h.keyPath.trim()) {
      setError("Bitte einen Schlüssel auswählen.");
      return;
    }
    setBusy(true);
    try {
      const s = useStore.getState();
      const secretArg = clearSecret ? "" : secret ? secret : null;
      const saved = await s.saveHost({ ...h, name: h.name.trim() || h.host.trim(), host: h.host.trim() }, secretArg);
      close();
      if (connect) s.openHost(saved);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const secretLabel = h.auth === "password" ? "Passwort" : "Passphrase (optional)";

  return (
    <Modal onClose={close} wide>
      <div className="dialog-head">
        <h2>{initial ? "Host bearbeiten" : "Neuer Host"}</h2>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(!initial);
        }}
      >
        <div className="dialog-body">
          <div className="row">
            <div className="field">
              <label>Name</label>
              <input className="input" value={h.name} onChange={(e) => set("name", e.target.value)} placeholder="z. B. Lobby" autoFocus />
            </div>
            <div className="field">
              <label>Gruppe</label>
              <input className="input" list="groups" value={h.group} onChange={(e) => set("group", e.target.value)} placeholder="optional" />
              <datalist id="groups">
                {groups.map((g) => <option key={g} value={g} />)}
              </datalist>
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 3 }}>
              <label>Host</label>
              <input className="input mono" value={h.host} onChange={(e) => set("host", e.target.value)} onBlur={parseHost} placeholder="server.example.de oder user@ip:port" />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>Port</label>
              <input className="input mono" type="number" min={1} max={65535} value={h.port} onChange={(e) => set("port", Number(e.target.value) || 22)} />
            </div>
          </div>
          <div className="field">
            <label>Benutzer</label>
            <input className="input mono" value={h.username} onChange={(e) => set("username", e.target.value)} />
          </div>
          <div className="field">
            <label>Authentifizierung</label>
            <div>
              <div className="segmented">
                {(["password", "key"] as AuthMethod[]).map((m) => (
                  <button type="button" key={m} className={h.auth === m ? "active" : ""} onClick={() => set("auth", m)}>
                    {m === "password" ? "Passwort" : <><KeyRound size={13} /> SSH-Schlüssel</>}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {h.auth === "key" && (
            <div className="field">
              <label>Privater Schlüssel</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input className="input mono" value={h.keyPath} onChange={(e) => set("keyPath", e.target.value)} placeholder="C:\Users\…\.ssh\id_ed25519" />
                <button type="button" className="btn" onClick={browseKey}>
                  <FolderOpen size={14} /> Wählen
                </button>
                <button
                  type="button"
                  className="btn"
                  title="Vorhandene Schlüssel oder neuen erzeugen"
                  onClick={() => useStore.getState().openKeys({ onPick: (path) => set("keyPath", path) })}
                >
                  <KeyRound size={14} /> Schlüssel
                </button>
              </div>
            </div>
          )}
          <div className="field">
            <label>{secretLabel}</label>
            <input
              className="input"
              type="password"
              value={secret}
              disabled={clearSecret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={hasSecret ? "•••••••• gespeichert – leer lassen zum Beibehalten" : "Nicht speichern = beim Verbinden fragen"}
            />
            {hasSecret && (
              <label className="checkbox" style={{ marginTop: 2 }}>
                <input type="checkbox" checked={clearSecret} onChange={(e) => setClearSecret(e.target.checked)} />
                Gespeichertes {h.auth === "password" ? "Passwort" : "Passphrase"} entfernen
              </label>
            )}
          </div>
          <div className="field">
            <label>Icon</label>
            <div className="icon-picker">
              <HostAvatar host={h} size={44} />
              <button type="button" className="btn" onClick={browseIcon}>
                <ImagePlus size={14} /> {h.icon ? "Ändern" : "Bild wählen"}
              </button>
              {h.icon && (
                <button type="button" className="btn ghost" onClick={() => set("icon", "")}>
                  Entfernen
                </button>
              )}
              <span className="hint">PNG, JPG, SVG · max. 3 MB</span>
            </div>
          </div>
          <div className="field">
            <label>Farbe</label>
            <div className="colors">
              {COLORS.map((c) => (
                <button
                  type="button"
                  key={c || "none"}
                  className={`swatch ${c ? "" : "none"} ${h.color === c ? "active" : ""}`}
                  style={c ? { background: c } : undefined}
                  onClick={() => set("color", c)}
                  title={c || "Keine"}
                />
              ))}
            </div>
          </div>
          {error && <div className="notice danger">{error}</div>}
        </div>
        <div className="dialog-foot">
          <span className="left" style={{ color: "var(--muted)", fontSize: 12 }}>
            Geheimnisse liegen in der Windows-Anmeldeinformationsverwaltung.
          </span>
          <button type="button" className="btn ghost" onClick={close}>Abbrechen</button>
          <button type="button" className="btn" disabled={busy} onClick={() => save(false)}>Speichern</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => save(true)}>Speichern & Verbinden</button>
        </div>
      </form>
    </Modal>
  );
}

function SecretDialog() {
  const req = useStore((s) => s.secretReq)!;
  const [value, setValue] = useState("");
  const [save, setSave] = useState(false);
  const isPw = req.host.auth === "password";
  const cancel = () => req.resolve(null);

  return (
    <Modal onClose={cancel}>
      <form onSubmit={(e) => { e.preventDefault(); req.resolve({ secret: value, save }); }}>
        <div className="dialog-head">
          <h2>{isPw ? "Passwort" : "Schlüssel-Passphrase"}</h2>
        </div>
        <div className="dialog-body">
          <p>
            <span style={{ fontFamily: "var(--mono)", color: "var(--text)" }}>
              {req.host.username}@{req.host.host}
            </span>
          </p>
          {req.error && <div className="notice danger">{req.error}</div>}
          <input className="input" type="password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={isPw ? "Passwort" : "Passphrase"} />
          <label className="checkbox">
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
            Sicher speichern (Windows-Anmeldeinformationen)
          </label>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={cancel}>Abbrechen</button>
          <button type="submit" className="btn primary" disabled={!value}>Verbinden</button>
        </div>
      </form>
    </Modal>
  );
}

function HostKeyDialog() {
  const p = useStore((s) => s.hostKeyQueue[0]);
  const answer = (accept: boolean) => {
    api.hostkeyAnswer(p.id, accept);
    useStore.setState((s) => ({ hostKeyQueue: s.hostKeyQueue.slice(1) }));
  };

  return (
    <Modal onClose={() => answer(false)}>
      <div className="dialog-head">
        {p.changed ? <ShieldAlert size={20} color="var(--danger)" /> : <ShieldCheck size={20} color="var(--accent)" />}
        <h2>{p.changed ? "Host-Key hat sich geändert!" : "Unbekannter Host"}</h2>
      </div>
      <div className="dialog-body">
        {p.changed ? (
          <div className="notice danger">
            <ShieldAlert size={16} />
            <span>
              Der Schlüssel von <b>{p.host}:{p.port}</b> stimmt nicht mit dem gespeicherten überein. Das kann eine Neuinstallation
              sein – oder ein Man-in-the-Middle-Angriff. Nur akzeptieren, wenn du die Änderung erwartest.
            </span>
          </div>
        ) : (
          <p>
            Zum ersten Mal mit <b style={{ color: "var(--text)" }}>{p.host}:{p.port}</b> verbunden. Prüfe den Fingerprint, bevor du
            ihm vertraust.
          </p>
        )}
        <div className="field">
          <label>{p.algorithm}</label>
          <div className="fingerprint">{p.fingerprint}</div>
        </div>
      </div>
      <div className="dialog-foot">
        <button className="btn ghost" onClick={() => answer(false)}>Abbrechen</button>
        <button className={`btn ${p.changed ? "danger" : "primary"}`} onClick={() => answer(true)}>
          {p.changed ? "Neuen Schlüssel akzeptieren" : "Vertrauen & verbinden"}
        </button>
      </div>
    </Modal>
  );
}

function PromptDialog() {
  const req = useStore((s) => s.promptReq)!;
  const [value, setValue] = useState(req.value);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = req.value.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : req.value.length);
  }, [req.value]);

  return (
    <Modal onClose={() => req.resolve(null)}>
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) req.resolve(value.trim()); }}>
        <div className="dialog-head"><h2>{req.title}</h2></div>
        <div className="dialog-body">
          <div className="field">
            {req.label && <label>{req.label}</label>}
            <input ref={ref} className="input mono" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={() => req.resolve(null)}>Abbrechen</button>
          <button type="submit" className="btn primary" disabled={!value.trim()}>{req.confirmText}</button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmDialog() {
  const req = useStore((s) => s.confirmReq)!;
  return (
    <Modal onClose={() => req.resolve(false)}>
      <div className="dialog-head"><h2>{req.title}</h2></div>
      <div className="dialog-body"><p style={{ whiteSpace: "pre-wrap" }}>{req.message}</p></div>
      <div className="dialog-foot">
        <button className="btn ghost" onClick={() => req.resolve(false)}>Abbrechen</button>
        <button className={`btn ${req.danger ? "danger" : "primary"}`} autoFocus onClick={() => req.resolve(true)}>
          {req.confirmText}
        </button>
      </div>
    </Modal>
  );
}

export function Dialogs() {
  const hostDialog = useStore((s) => s.hostDialog);
  const secretReq = useStore((s) => s.secretReq);
  const hostKey = useStore((s) => s.hostKeyQueue[0]);
  const promptReq = useStore((s) => s.promptReq);
  const confirmReq = useStore((s) => s.confirmReq);

  return (
    <>
      {hostDialog && <HostDialog key={hostDialog.host?.id ?? "new"} initial={hostDialog.host} />}
      {secretReq && <SecretDialog key={secretReq.host.id + (secretReq.error ?? "")} />}
      {hostKey && <HostKeyDialog key={hostKey.id} />}
      {promptReq && <PromptDialog key={promptReq.title + promptReq.value} />}
      {confirmReq && <ConfirmDialog />}
    </>
  );
}
