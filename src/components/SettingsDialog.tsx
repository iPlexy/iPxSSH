import { useEffect, useState, type ReactNode } from "react";
import { Cable, FileCode2, FolderTree, Palette, RotateCcw, SquareTerminal, X } from "lucide-react";
import { useStore } from "../store";
import { ACCENTS, FONT_PRESETS, type Settings } from "../settings";

type Section = "appearance" | "terminal" | "editor" | "files" | "connection";

const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: "appearance", label: "Darstellung", icon: <Palette size={15} /> },
  { id: "terminal", label: "Terminal", icon: <SquareTerminal size={15} /> },
  { id: "editor", label: "Editor", icon: <FileCode2 size={15} /> },
  { id: "files", label: "Dateien", icon: <FolderTree size={15} /> },
  { id: "connection", label: "Verbindung", icon: <Cable size={15} /> },
];

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <div>{label}</div>
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} className={`toggle ${value ? "on" : ""}`} onClick={() => onChange(!value)}>
      <span />
    </button>
  );
}

function NumberInput({ value, onChange, min, max, step = 1, suffix }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (Number.isFinite(n)) {
      const v = clamp(n);
      onChange(v);
      setText(String(v));
    } else setText(String(value));
  };
  const nudge = (dir: 1 | -1) => onChange(clamp(Number((value + dir * step).toFixed(4))));
  return (
    <div className="num-input">
      <input className="input mono" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            nudge(e.key === "ArrowUp" ? 1 : -1);
          }
        }} />
      {suffix && <span>{suffix}</span>}
    </div>
  );
}

function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button type="button" key={String(o.value)} className={o.value === value ? "active" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsDialog() {
  const s = useStore((st) => st.settings);
  const update = useStore((st) => st.updateSettings);
  const reset = useStore((st) => st.resetSettings);
  const confirm = useStore((st) => st.confirm);
  const close = () => useStore.getState().setSettingsOpen(false);
  const [section, setSection] = useState<Section>("appearance");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useStore.getState().confirmReq) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>);
  const isPreset = FONT_PRESETS.some((f) => f.value === s.termFontFamily);

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog settings">
        <nav className="set-nav">
          <div className="set-nav-title">Einstellungen</div>
          {SECTIONS.map((x) => (
            <button key={x.id} className={section === x.id ? "active" : ""} onClick={() => setSection(x.id)}>
              {x.icon}
              {x.label}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button
            className="set-reset"
            onClick={async () => {
              if (await confirm({ title: "Zurücksetzen?", message: "Alle Einstellungen auf Standard zurücksetzen.", confirmText: "Zurücksetzen", danger: true })) reset();
            }}
          >
            <RotateCcw size={14} /> Standard
          </button>
        </nav>

        <div className="set-content">
          <div className="set-head">
            <h2>{SECTIONS.find((x) => x.id === section)!.label}</h2>
            <button className="icon-btn" onClick={close} title="Schließen (Esc)">
              <X size={16} />
            </button>
          </div>

          <div className="set-body">
            {section === "appearance" && (
              <Row label="Akzentfarbe" hint="Buttons, Cursor, Markierungen">
                <div className="colors">
                  {ACCENTS.map((c) => (
                    <button key={c} type="button" className={`swatch ${s.accent === c ? "active" : ""}`} style={{ background: c }} onClick={() => set("accent")(c)} />
                  ))}
                  <label className="swatch custom" title="Eigene Farbe" style={{ background: ACCENTS.includes(s.accent) ? undefined : s.accent }}>
                    <input type="color" value={s.accent} onChange={(e) => set("accent")(e.target.value)} />
                  </label>
                </div>
              </Row>
            )}

            {section === "terminal" && (
              <>
                <Row label="Schriftart">
                  <select className="input" value={isPreset ? s.termFontFamily : "__custom"} onChange={(e) => e.target.value !== "__custom" && set("termFontFamily")(e.target.value)}>
                    {FONT_PRESETS.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
                    {!isPreset && <option value="__custom">Eigene</option>}
                  </select>
                </Row>
                <Row label="Eigene Schriftart" hint="CSS font-family, muss installiert sein">
                  <input className="input mono" value={s.termFontFamily} onChange={(e) => set("termFontFamily")(e.target.value)} />
                </Row>
                <Row label="Schriftgröße">
                  <NumberInput value={s.termFontSize} min={8} max={32} onChange={set("termFontSize")} suffix="px" />
                </Row>
                <Row label="Zeilenhöhe">
                  <NumberInput value={s.termLineHeight} min={1} max={2} step={0.05} onChange={set("termLineHeight")} />
                </Row>
                <Row label="Cursor">
                  <Segmented value={s.termCursorStyle} onChange={set("termCursorStyle")} options={[{ value: "bar", label: "Strich" }, { value: "block", label: "Block" }, { value: "underline", label: "Unterstrich" }]} />
                </Row>
                <Row label="Cursor blinkt">
                  <Toggle value={s.termCursorBlink} onChange={set("termCursorBlink")} />
                </Row>
                <Row label="Scrollback" hint="Zeilen im Verlauf">
                  <NumberInput value={s.termScrollback} min={500} max={200000} onChange={set("termScrollback")} suffix="Zeilen" />
                </Row>
                <Row label="Beim Markieren kopieren">
                  <Toggle value={s.termCopyOnSelect} onChange={set("termCopyOnSelect")} />
                </Row>
                <Row label="Rechtsklick" hint="Mit Auswahl wird immer kopiert">
                  <Segmented value={s.termRightClick} onChange={set("termRightClick")} options={[{ value: "paste", label: "Einfügen" }, { value: "menu-off", label: "Nichts" }]} />
                </Row>
              </>
            )}

            {section === "editor" && (
              <>
                <Row label="Schriftgröße">
                  <NumberInput value={s.editorFontSize} min={8} max={32} step={0.5} onChange={set("editorFontSize")} suffix="px" />
                </Row>
                <Row label="Tabbreite" hint="Wird bei erkannter Einrückung überschrieben">
                  <Segmented value={s.editorTabSize} onChange={set("editorTabSize")} options={[{ value: 2, label: "2" }, { value: 4, label: "4" }, { value: 8, label: "8" }]} />
                </Row>
                <Row label="Zeilenumbruch">
                  <Toggle value={s.editorWordWrap} onChange={set("editorWordWrap")} />
                </Row>
                <Row label="Minimap">
                  <Toggle value={s.editorMinimap} onChange={set("editorMinimap")} />
                </Row>
              </>
            )}

            {section === "files" && (
              <>
                <Row label="Versteckte Dateien anzeigen" hint="Standard für neue Dateiansichten">
                  <Toggle value={s.filesShowHidden} onChange={set("filesShowHidden")} />
                </Row>
                <Row label="Löschen bestätigen">
                  <Toggle value={s.filesConfirmDelete} onChange={set("filesConfirmDelete")} />
                </Row>
              </>
            )}

            {section === "connection" && (
              <>
                <Row label="Verbindungs-Timeout" hint="Für den Verbindungsaufbau">
                  <NumberInput value={s.connTimeout} min={3} max={300} onChange={set("connTimeout")} suffix="Sek." />
                </Row>
                <Row label="Keepalive-Intervall" hint="0 = aus · gilt für neue Verbindungen">
                  <NumberInput value={s.connKeepalive} min={0} max={600} onChange={set("connKeepalive")} suffix="Sek." />
                </Row>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
