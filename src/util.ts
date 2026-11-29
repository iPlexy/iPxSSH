export function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export function formatDate(sec: number | null): string {
  if (!sec) return "";
  const d = new Date(sec * 1000);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: sameYear ? undefined : "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatPerms(p: number | null): string {
  if (p == null) return "";
  const chars = "rwxrwxrwx";
  let s = "";
  for (let i = 0; i < 9; i++) s += p & (1 << (8 - i)) ? chars[i] : "-";
  return s;
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const remoteJoin = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`);

export function remoteParent(p: string): string {
  if (p === "/" || p === "") return "/";
  const trimmed = p.replace(/\/+$/, "");
  const i = trimmed.lastIndexOf("/");
  return i <= 0 ? "/" : trimmed.slice(0, i);
}

const isWin = navigator.userAgent.includes("Windows");
export const localSep = isWin ? "\\" : "/";

export const localJoin = (dir: string, name: string) =>
  dir.endsWith("\\") || dir.endsWith("/") ? dir + name : dir + localSep + name;

// "" = Laufwerke (Windows)
export function localParent(p: string): string {
  if (isWin) {
    if (/^[A-Za-z]:\\?$/.test(p)) return "";
    const trimmed = p.replace(/[\\/]+$/, "");
    const i = trimmed.lastIndexOf("\\");
    if (i < 0) return "";
    const parent = trimmed.slice(0, i);
    return /^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent;
  }
  return remoteParent(p);
}

const LANGS: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
  ts: "typescript", tsx: "typescript", json: "json", md: "markdown",
  yml: "yaml", yaml: "yaml", toml: "ini", ini: "ini", conf: "ini", cfg: "ini", properties: "ini",
  env: "ini", sh: "shell", bash: "shell", zsh: "shell", py: "python", java: "java", kt: "kotlin",
  rs: "rust", go: "go", php: "php", rb: "ruby", c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp",
  html: "html", htm: "html", css: "css", scss: "scss", less: "less", xml: "xml", sql: "sql",
  lua: "lua", dockerfile: "dockerfile", ps1: "powershell", bat: "bat", vue: "html", svg: "xml",
};

export function languageFor(path: string): string {
  const name = path.split("/").pop()!.toLowerCase();
  if (name === "dockerfile") return "dockerfile";
  if (name === "nginx.conf" || name.endsWith(".nginx")) return "ini";
  const ext = name.includes(".") ? name.split(".").pop()! : "";
  return LANGS[ext] ?? "plaintext";
}
