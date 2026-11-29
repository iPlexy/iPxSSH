export type CursorStyle = "bar" | "block" | "underline";
export type RightClick = "paste" | "menu-off";

export interface Settings {
  accent: string;

  termFontFamily: string;
  termFontSize: number;
  termLineHeight: number;
  termCursorStyle: CursorStyle;
  termCursorBlink: boolean;
  termScrollback: number;
  termCopyOnSelect: boolean;
  termRightClick: RightClick;

  editorFontSize: number;
  editorTabSize: number;
  editorWordWrap: boolean;
  editorMinimap: boolean;

  filesShowHidden: boolean;
  filesConfirmDelete: boolean;

  connTimeout: number;
  connKeepalive: number;
}

export const DEFAULT_SETTINGS: Settings = {
  accent: "#3ddc97",

  termFontFamily: '"Cascadia Mono", "Cascadia Code", "JetBrains Mono", Consolas, monospace',
  termFontSize: 14,
  termLineHeight: 1.15,
  termCursorStyle: "bar",
  termCursorBlink: true,
  termScrollback: 20000,
  termCopyOnSelect: false,
  termRightClick: "paste",

  editorFontSize: 13.5,
  editorTabSize: 2,
  editorWordWrap: false,
  editorMinimap: true,

  filesShowHidden: true,
  filesConfirmDelete: true,

  connTimeout: 15,
  connKeepalive: 30,
};

export const ACCENTS = ["#3ddc97", "#6ab0ff", "#b18cff", "#f5b84a", "#f2626b", "#4fd1e8", "#ff8ad8", "#e4e7eb"];

export const FONT_PRESETS = [
  { label: "Cascadia Mono", value: DEFAULT_SETTINGS.termFontFamily },
  { label: "Cascadia Code", value: '"Cascadia Code", Consolas, monospace' },
  { label: "JetBrains Mono", value: '"JetBrains Mono", Consolas, monospace' },
  { label: "Fira Code", value: '"Fira Code", Consolas, monospace' },
  { label: "Consolas", value: "Consolas, monospace" },
  { label: "Courier New", value: '"Courier New", monospace' },
];

export function mergeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (v !== undefined && typeof v === typeof DEFAULT_SETTINGS[k]) (out as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

export function applyAccent(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const root = document.documentElement.style;
  root.setProperty("--accent", hex);
  root.setProperty("--accent-dim", `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.setProperty("--accent-text", lum > 0.55 ? "#06140d" : "#ffffff");
}
