import { useCallback, useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { Save, X } from "lucide-react";
import { api, errMsg } from "../api";
import { useStore } from "../store";
import { languageFor } from "../util";
import { monaco } from "./monaco";

interface Props {
  connId: string;
  path: string;
  onClose: () => void;
}

export default function EditorView({ connId, path, onClose }: Props) {
  const toast = useStore((s) => s.toast);
  const settings = useStore((s) => s.settings);
  const [original, setOriginal] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const dirty = original !== null && value !== original;
  const language = languageFor(path);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    api
      .sftpReadText(connId, path)
      .then((text) => {
        setOriginal(text);
        setValue(text);
      })
      .catch((e) => {
        const m = errMsg(e);
        toast("error", m === "BINARY" ? "Binärdateien können nicht bearbeitet werden." : m);
        onCloseRef.current();
      });
  }, [connId, path, toast]);

  const save = useCallback(async () => {
    const content = editorRef.current?.getValue() ?? value;
    setSaving(true);
    try {
      await api.sftpWriteText(connId, path, content);
      setOriginal(content);
      toast("success", "Gespeichert");
    } catch (e) {
      toast("error", `Speichern fehlgeschlagen: ${errMsg(e)}`);
    } finally {
      setSaving(false);
    }
  }, [connId, path, value, toast]);

  const saveRef = useRef(save);
  saveRef.current = save;

  const close = async () => {
    if (dirty) {
      const ok = await useStore.getState().confirm({
        title: "Ungespeicherte Änderungen",
        message: "Änderungen verwerfen und Editor schließen?",
        confirmText: "Verwerfen",
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  };

  return (
    <div className="editor">
      <div className="editor-bar">
        {dirty && <div className="dirty" title="Ungespeichert" />}
        <div className="path" title={path}>{path}</div>
        <span className="lang">{language}</span>
        <button className="btn primary" onClick={save} disabled={!dirty || saving}>
          <Save size={14} /> Speichern
          <span className="kbd" style={{ color: "inherit", borderColor: "rgba(0,0,0,.25)" }}>Strg+S</span>
        </button>
        <button className="icon-btn" onClick={close} title="Schließen">
          <X size={16} />
        </button>
      </div>
      <div className="editor-body">
        {original === null ? (
          <div className="overlay-state" style={{ position: "relative", height: "100%" }}>
            <div className="spinner" />
          </div>
        ) : (
          <Editor
            theme="ipx-dark"
            path={`ipx://${connId}${path}`}
            defaultLanguage={language}
            defaultValue={original}
            onChange={(v) => setValue(v ?? "")}
            onMount={(editor) => {
              editorRef.current = editor;
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
              editor.focus();
            }}
            options={{
              fontFamily: settings.termFontFamily,
              fontSize: settings.editorFontSize,
              fontLigatures: true,
              wordWrap: settings.editorWordWrap ? "on" : "off",
              minimap: { enabled: settings.editorMinimap, scale: 1, renderCharacters: false },
              smoothScrolling: true,
              cursorSmoothCaretAnimation: "on",
              padding: { top: 10 },
              scrollBeyondLastLine: false,
              renderWhitespace: "selection",
              automaticLayout: true,
              tabSize: settings.editorTabSize,
              detectIndentation: true,
            }}
          />
        )}
      </div>
    </div>
  );
}
