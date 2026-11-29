import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

monaco.editor.defineTheme("ipx-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "5c6672", fontStyle: "italic" },
    { token: "keyword", foreground: "b18cff" },
    { token: "string", foreground: "3ddc97" },
    { token: "number", foreground: "f5b84a" },
    { token: "type", foreground: "4fd1e8" },
  ],
  colors: {
    "editor.background": "#0e1013",
    "editor.foreground": "#dfe3e8",
    "editorLineNumber.foreground": "#3a434e",
    "editorLineNumber.activeForeground": "#a9b1bb",
    "editor.lineHighlightBackground": "#151a1f",
    "editor.selectionBackground": "#3ddc9733",
    "editorCursor.foreground": "#3ddc97",
    "editorIndentGuide.background1": "#1d2329",
    "editorWidget.background": "#191d22",
    "editorWidget.border": "#323a44",
    "scrollbarSlider.background": "#2b323b88",
    "scrollbarSlider.hoverBackground": "#3a434e",
  },
});

loader.config({ monaco });

export { monaco };
