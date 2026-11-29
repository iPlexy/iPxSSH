import { Channel, invoke } from "@tauri-apps/api/core";

export type AuthMethod = "password" | "key";

export interface Host {
  id: string;
  name: string;
  group: string;
  host: string;
  port: number;
  username: string;
  auth: AuthMethod;
  keyPath: string;
  color: string;
  icon: string;
  snippets: Snippet[];
  // nur im Speicher (Safe)
  ephemeral?: boolean;
  safeEntry?: string;
}

export interface SafeOpen {
  host: Host;
  view: "terminal" | "files";
}

export interface Snippet {
  id: string;
  label: string;
  color: string;
  // pro Zeile ein Befehl, dazu @sleep N / @wait TEXT
  commands: string;
  autoEnter: boolean;
  confirm: boolean;
  delayMs: number;
}

export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  isLink: boolean;
  size: number;
  modified: number | null;
  permissions: number | null;
}

export type ShellEvent =
  | { type: "data"; data: string }
  | { type: "exit"; code: number }
  | { type: "closed" };

export type Progress =
  | { type: "file"; name: string; done: number; total: number }
  | { type: "done" };

export interface HostKeyPrompt {
  id: string;
  host: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  changed: boolean;
}

export interface KeyInfo {
  path: string;
  publicKey: string;
  algorithm: string;
  comment: string;
  fingerprint: string;
  encrypted: boolean;
}

export type KeyKind = "ed25519" | "rsa" | "ecdsa";

export const api = {
  hostsList: () => invoke<Host[]>("hosts_list"),
  hostSave: (host: Host, secret?: string | null) =>
    invoke<Host>("host_save", { host, secret: secret ?? null }),
  hostDelete: (id: string) => invoke<void>("host_delete", { id }),
  hostHasSecret: (id: string) => invoke<boolean>("host_has_secret", { id }),
  iconFromFile: (path: string) => invoke<string>("icon_from_file", { path }),

  settingsLoad: () => invoke<unknown>("settings_load"),
  settingsSave: (settings: unknown) => invoke<void>("settings_save", { settings }),

  connect: (
    hostId: string,
    secret: string | null,
    saveSecret: boolean,
    opts: { timeoutSecs: number; keepaliveSecs: number },
  ) => invoke<string>("ssh_connect", { hostId, secret, saveSecret, ...opts }),
  disconnect: (connId: string) => invoke<void>("ssh_disconnect", { connId }),
  hostkeyAnswer: (id: string, accept: boolean) => invoke<void>("hostkey_answer", { id, accept }),

  openShell: (connId: string, cols: number, rows: number, onEvent: Channel<ShellEvent>) =>
    invoke<string>("ssh_open_shell", { connId, cols, rows, onEvent }),
  write: (connId: string, shellId: string, data: string) =>
    invoke<void>("ssh_write", { connId, shellId, data }),
  resize: (connId: string, shellId: string, cols: number, rows: number) =>
    invoke<void>("ssh_resize", { connId, shellId, cols, rows }),
  closeShell: (connId: string, shellId: string) =>
    invoke<void>("ssh_close_shell", { connId, shellId }),

  sftpHome: (connId: string) => invoke<string>("sftp_home", { connId }),
  sftpList: (connId: string, path: string) => invoke<Entry[]>("sftp_list", { connId, path }),
  sftpMkdir: (connId: string, path: string) => invoke<void>("sftp_mkdir", { connId, path }),
  sftpRemove: (connId: string, path: string, isDir: boolean) =>
    invoke<void>("sftp_remove", { connId, path, isDir }),
  sftpRename: (connId: string, from: string, to: string) =>
    invoke<void>("sftp_rename", { connId, from, to }),
  sftpReadText: (connId: string, path: string) => invoke<string>("sftp_read_text", { connId, path }),
  sftpWriteText: (connId: string, path: string, content: string) =>
    invoke<void>("sftp_write_text", { connId, path, content }),
  sftpUpload: (connId: string, localPaths: string[], remoteDir: string, onProgress: Channel<Progress>) =>
    invoke<void>("sftp_upload", { connId, localPaths, remoteDir, onProgress }),
  sftpDownload: (
    connId: string,
    items: { path: string; isDir: boolean }[],
    localDir: string,
    onProgress: Channel<Progress>,
  ) => invoke<void>("sftp_download", { connId, items, localDir, onProgress }),

  keyDefaultDir: () => invoke<string>("key_default_dir"),
  keyList: () => invoke<KeyInfo[]>("key_list"),
  keyInfo: (path: string) => invoke<KeyInfo>("key_info", { path }),
  keyGenerate: (o: { kind: KeyKind; bits?: number; comment: string; passphrase: string; path: string; overwrite: boolean }) =>
    invoke<KeyInfo>("key_generate", o),
  keyInstall: (connId: string, publicKey: string) => invoke<boolean>("key_install", { connId, publicKey }),

  safeTakePending: () => invoke<SafeOpen[]>("safe_take_pending"),
  safeForget: (hostId: string) => invoke<void>("safe_forget", { hostId }),

  localHome: () => invoke<string>("local_home"),
  localDrives: () => invoke<string[]>("local_drives"),
  localList: (path: string) => invoke<Entry[]>("local_list", { path }),
  localMkdir: (path: string) => invoke<void>("local_mkdir", { path }),
  localRemove: (path: string, isDir: boolean) => invoke<void>("local_remove", { path, isDir }),
};

export const errMsg = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
