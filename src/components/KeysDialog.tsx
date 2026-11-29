import { useCallback, useEffect, useMemo, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Check, Copy, KeyRound, Loader2, Lock, Plus, Server, Wand2 } from "lucide-react";
import { api, errMsg, type KeyInfo, type KeyKind } from "../api";
import { useStore } from "../store";
import { Modal } from "./Dialogs";

const KINDS: { id: KeyKind; label: string; file: string }[] = [
  { id: "ed25519", label: "Ed25519", file: "id_ed25519" },
  { id: "rsa", label: "RSA", file: "id_rsa" },
  { id: "ecdsa", label: "ECDSA", file: "id_ecdsa" },
];

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

function freeName(base: string, taken: Set<string>) {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

export function KeysDialog() {
  const req = useStore((s) => s.keysDialog)!;
  const toast = useStore((s) => s.toast);
  const close = useCallback(() => useStore.setState({ keysDialog: null }), []);

  const [keys, setKeys] = useState<KeyInfo[] | null>(null);
  const [dir, setDir] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<"list" | "new">("list");
  const [installing, setInstalling] = useState<string | null>(null);

  const reload = useCallback(async (select?: string) => {
    try {
      const [list, d] = await Promise.all([api.keyList(), api.keyDefaultDir()]);
      setKeys(list);
      setDir(d);
      if (select) setSelected(select);
      else setSelected((cur) => cur ?? list[0]?.path ?? null);
      if (list.length === 0) setMode("new");
    } catch (e) {
      toast("error", errMsg(e));
      setKeys([]);
    }
  }, [toast]);

  useEffect(() => {
    reload();
  }, [reload]);

  const copy = async (k: KeyInfo) => {
    await writeText(k.publicKey);
    toast("success", "Public Key kopiert");
  };

  const install = async (k: KeyInfo) => {
    if (!req.connId) return;
    setInstalling(k.path);
    try {
      const added = await api.keyInstall(req.connId, k.publicKey);
      toast(added ? "success" : "info", added ? `Key auf ${req.hostLabel ?? "Server"} installiert` : "Key ist dort schon eingetragen");
    } catch (e) {
      toast("error", `Installation fehlgeschlagen: ${errMsg(e)}`);
    } finally {
      setInstalling(null);
    }
  };

  const pick = (k: KeyInfo) => {
    req.onPick?.(k.path);
    close();
  };

  const title = req.onPick ? "Schlüssel wählen" : req.connId ? `Key auf ${req.hostLabel ?? "Server"} installieren` : "SSH-Schlüssel";

  return (
    <Modal onClose={close} className="keys">
      <div className="dialog-head">
        <KeyRound size={18} color="var(--accent)" />
        <h2>{title}</h2>
        <div className="segmented">
          <button className={mode === "list" ? "active" : ""} onClick={() => setMode("list")} disabled={!keys?.length}>
            Vorhanden{keys?.length ? ` (${keys.length})` : ""}
          </button>
          <button className={mode === "new" ? "active" : ""} onClick={() => setMode("new")}>
            <Plus size={13} /> Neu
          </button>
        </div>
      </div>

      {mode === "new" ? (
        <NewKeyForm
          dir={dir}
          taken={new Set((keys ?? []).map((k) => baseName(k.path)))}
          onCancel={keys?.length ? () => setMode("list") : close}
          onCreated={async (k) => {
            await reload(k.path);
            setMode("list");
          }}
        />
      ) : (
        <>
          <div className="dialog-body">
            {keys === null ? (
              <div className="keys-empty"><Loader2 className="spin" size={16} /> Lade…</div>
            ) : (
              <div className="key-list">
                {keys.map((k) => {
                  const active = k.path === selected;
                  return (
                    <div
                      key={k.path}
                      className={`key-item ${active ? "active" : ""}`}
                      onClick={() => setSelected(k.path)}
                      onDoubleClick={() => req.onPick && pick(k)}
                    >
                      <div className="key-top">
                        <span className="key-name">{baseName(k.path)}</span>
                        <span className="key-algo">{k.algorithm}</span>
                        {k.encrypted && <span title="Mit Passphrase geschützt"><Lock size={12} /></span>}
                        <span className="key-comment">{k.comment}</span>
                      </div>
                      <div className="key-fp">{k.fingerprint}</div>
                      {active && (
                        <>
                          <div className="fingerprint key-pub">{k.publicKey}</div>
                          <div className="key-actions">
                            <button className="btn" onClick={(e) => { e.stopPropagation(); copy(k); }}>
                              <Copy size={14} /> Public Key kopieren
                            </button>
                            {req.connId && (
                              <button className="btn" disabled={installing !== null} onClick={(e) => { e.stopPropagation(); install(k); }}>
                                {installing === k.path ? <Loader2 className="spin" size={14} /> : <Server size={14} />} Auf Server installieren
                              </button>
                            )}
                            {req.onPick && (
                              <button className="btn primary" onClick={(e) => { e.stopPropagation(); pick(k); }}>
                                <Check size={14} /> Verwenden
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="dialog-foot">
            <span className="left" style={{ color: "var(--muted)", fontSize: 12 }}>
              {dir}
            </span>
            <button className="btn ghost" onClick={close}>Schließen</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function NewKeyForm({
  dir,
  taken,
  onCancel,
  onCreated,
}: {
  dir: string;
  taken: Set<string>;
  onCancel: () => void;
  onCreated: (k: KeyInfo) => void;
}) {
  const toast = useStore((s) => s.toast);
  const [kind, setKind] = useState<KeyKind>("ed25519");
  const [bits, setBits] = useState(4096);
  const defaultName = useMemo(() => freeName(KINDS.find((k) => k.id === kind)!.file, taken), [kind, taken]);
  const [name, setName] = useState<string | null>(null);
  const [comment, setComment] = useState("iPxSSH");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileName = (name ?? defaultName).trim();
  const sep = dir.includes("\\") ? "\\" : "/";
  const path = dir ? `${dir}${sep}${fileName}` : fileName;

  const generate = async (overwrite = false) => {
    if (!fileName || /[\\/:*?"<>|]/.test(fileName)) return setError("Ungültiger Dateiname.");
    if (pass !== pass2) return setError("Die Passphrasen stimmen nicht überein.");
    setError(null);
    setBusy(true);
    try {
      const k = await api.keyGenerate({ kind, bits: kind === "rsa" ? bits : undefined, comment, passphrase: pass, path, overwrite });
      toast("success", `Schlüssel ${fileName} erzeugt`);
      onCreated(k);
    } catch (e) {
      if (errMsg(e) === "EXISTS") {
        setBusy(false);
        const ok = await useStore.getState().confirm({
          title: "Datei existiert bereits",
          message: `${fileName} gibt es schon. Überschreiben? Der alte Schlüssel ist danach weg.`,
          confirmText: "Überschreiben",
          danger: true,
        });
        if (ok) return generate(true);
        return;
      }
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); generate(); }}>
      <div className="dialog-body">
        <div className="field">
          <label>Typ</label>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div className="segmented">
              {KINDS.map((k) => (
                <button type="button" key={k.id} className={kind === k.id ? "active" : ""} onClick={() => setKind(k.id)}>
                  {k.label}
                </button>
              ))}
            </div>
            {kind === "rsa" && (
              <div className="segmented">
                {[2048, 3072, 4096].map((b) => (
                  <button type="button" key={b} className={bits === b ? "active" : ""} onClick={() => setBits(b)}>
                    {b}
                  </button>
                ))}
              </div>
            )}
            <span className="hint">
              {kind === "ed25519" ? "Empfohlen – kurz, schnell, sicher" : kind === "rsa" ? "Für alte Server" : "NIST P-256"}
            </span>
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label>Dateiname</label>
            <input className="input mono" value={name ?? defaultName} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label>Kommentar</label>
            <input className="input mono" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="z. B. dennis@pc" />
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label>Passphrase (optional)</label>
            <input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="leer = ohne" />
          </div>
          <div className="field">
            <label>Wiederholen</label>
            <input className="input" type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} disabled={!pass} />
          </div>
        </div>
        <div className="hint mono-hint">{path}{" "}+ .pub</div>
        {error && <div className="notice danger">{error}</div>}
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn ghost" onClick={onCancel}>Abbrechen</button>
        <button type="submit" className="btn primary" disabled={busy || !dir}>
          {busy ? <Loader2 className="spin" size={14} /> : <Wand2 size={14} />} {busy ? "Erzeuge…" : "Erzeugen"}
        </button>
      </div>
    </form>
  );
}
