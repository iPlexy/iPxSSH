import { create } from "zustand";
import { api, errMsg, type Host, type HostKeyPrompt } from "./api";
import { applyAccent, DEFAULT_SETTINGS, mergeSettings, type Settings } from "./settings";

export type TabStatus = "connecting" | "connected" | "closed" | "error";
export type TabView = "terminal" | "files";

export interface Tab {
  id: string;
  hostId: string;
  title: string;
  color: string;
  status: TabStatus;
  connId?: string;
  error?: string;
  view: TabView;
  // bei Reconnect hochzählen, dann wird neu gemountet
  epoch: number;
}

export interface SecretRequest {
  host: Host;
  error?: string;
  resolve: (v: { secret: string; save: boolean } | null) => void;
}

export interface PromptRequest {
  title: string;
  label?: string;
  value: string;
  confirmText: string;
  resolve: (v: string | null) => void;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmText: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

export interface KeysDialogReq {
  // Host, für den gerade ein Key gewählt wird
  onPick?: (path: string) => void;
  // Verbindung für Public-Key-Install
  connId?: string;
  hostLabel?: string;
}

export interface Toast {
  id: number;
  kind: "error" | "info" | "success";
  text: string;
}

interface State {
  hosts: Host[];
  tabs: Tab[];
  activeTabId: string | null;

  hostDialog: { host: Host | null } | null;
  secretReq: SecretRequest | null;
  hostKeyQueue: HostKeyPrompt[];
  promptReq: PromptRequest | null;
  confirmReq: ConfirmRequest | null;
  toasts: Toast[];
  settings: Settings;
  settingsOpen: boolean;
  keysDialog: KeysDialogReq | null;
  openKeys: (req?: KeysDialogReq) => void;

  loadSettings: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;
  setSettingsOpen: (open: boolean) => void;

  loadHosts: () => Promise<void>;
  saveHost: (host: Host, secret?: string | null) => Promise<Host>;
  deleteHost: (id: string) => Promise<void>;

  openHost: (host: Host) => void;
  reconnect: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  setActive: (tabId: string | null) => void;
  setView: (tabId: string, view: TabView) => void;
  updateTab: (tabId: string, patch: Partial<Tab>) => void;

  openHostDialog: (host: Host | null) => void;
  askSecret: (host: Host, error?: string) => Promise<{ secret: string; save: boolean } | null>;
  prompt: (opts: Omit<PromptRequest, "resolve" | "confirmText"> & { confirmText?: string }) => Promise<string | null>;
  confirm: (opts: Omit<ConfirmRequest, "resolve" | "confirmText"> & { confirmText?: string }) => Promise<boolean>;
  toast: (kind: Toast["kind"], text: string) => void;
}

let toastId = 0;
const uid = () => crypto.randomUUID();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => {
  async function runConnect(tabId: string) {
    const tab = get().tabs.find((t) => t.id === tabId);
    const host = get().hosts.find((h) => h.id === tab?.hostId);
    if (!tab || !host) return;
    get().updateTab(tabId, { status: "connecting", error: undefined, connId: undefined });

    let secret: string | null = null;
    let save = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const { connTimeout, connKeepalive } = get().settings;
        const connId = await api.connect(host.id, secret, save, {
          timeoutSecs: connTimeout,
          keepaliveSecs: connKeepalive,
        });
        if (!get().tabs.some((t) => t.id === tabId)) {
          api.disconnect(connId); // Tab wurde während des Verbindens geschlossen
          return;
        }
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === tabId ? { ...t, connId, status: "connected", epoch: t.epoch + 1 } : t,
          ),
        }));
        return;
      } catch (e) {
        const m = errMsg(e);
        const passwordRetry = m === "AUTH_FAILED" && host.auth === "password";
        if (m === "SECRET_REQUIRED" || passwordRetry) {
          const r = await get().askSecret(host, passwordRetry ? "Anmeldung fehlgeschlagen – bitte erneut versuchen." : undefined);
          if (!r) {
            get().updateTab(tabId, { status: "error", error: "Anmeldung abgebrochen" });
            return;
          }
          secret = r.secret;
          save = r.save;
          continue;
        }
        const text =
          m === "AUTH_FAILED" ? "Schlüssel wurde vom Server abgelehnt"
          : m === "HOSTKEY_REJECTED" ? "Host-Key wurde abgelehnt"
          : m === "TIMEOUT" ? "Zeitüberschreitung beim Verbinden"
          : m;
        get().updateTab(tabId, { status: "error", error: text });
        return;
      }
    }
    get().updateTab(tabId, { status: "error", error: "Zu viele Fehlversuche" });
  }

  return {
    hosts: [],
    tabs: [],
    activeTabId: null,
    hostDialog: null,
    secretReq: null,
    hostKeyQueue: [],
    promptReq: null,
    confirmReq: null,
    toasts: [],
    settings: DEFAULT_SETTINGS,
    settingsOpen: false,
    keysDialog: null,
    openKeys: (req) => set({ keysDialog: req ?? {} }),

    loadSettings: async () => {
      const settings = mergeSettings(await api.settingsLoad());
      applyAccent(settings.accent);
      set({ settings });
    },
    updateSettings: (patch) => {
      const settings = { ...get().settings, ...patch };
      if (patch.accent) applyAccent(patch.accent);
      set({ settings });
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        api.settingsSave(get().settings).catch((e) => get().toast("error", `Einstellungen: ${errMsg(e)}`));
      }, 300);
    },
    resetSettings: () => get().updateSettings({ ...DEFAULT_SETTINGS }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    loadHosts: async () => {
      const saved = await api.hostsList();
      set((s) => ({ hosts: [...saved, ...s.hosts.filter((h) => h.ephemeral)] }));
    },
    saveHost: async (host, secret) => {
      if (host.ephemeral) {
        // Safe-Hosts nur im Speicher aktualisieren (z. B. Hotkey-Leiste)
        set((s) => ({ hosts: s.hosts.map((h) => (h.id === host.id ? host : h)) }));
        return host;
      }
      const saved = await api.hostSave(host, secret);
      await get().loadHosts();
      return saved;
    },
    deleteHost: async (id) => {
      await api.hostDelete(id);
      await get().loadHosts();
    },

    openHost: (host) => {
      const tab: Tab = {
        id: uid(),
        hostId: host.id,
        title: host.name || host.host,
        color: host.color,
        status: "connecting",
        view: "terminal",
        epoch: 0,
      };
      set((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
      runConnect(tab.id);
    },

    reconnect: (tabId) => {
      const tab = get().tabs.find((t) => t.id === tabId);
      if (tab?.connId) api.disconnect(tab.connId).catch(() => {});
      runConnect(tabId);
    },

    closeTab: (tabId) => {
      const { tabs, activeTabId } = get();
      const idx = tabs.findIndex((t) => t.id === tabId);
      const tab = tabs[idx];
      if (!tab) return;
      if (tab.connId) api.disconnect(tab.connId).catch(() => {});
      const rest = tabs.filter((t) => t.id !== tabId);
      const host = get().hosts.find((h) => h.id === tab.hostId);
      if (host?.ephemeral && !rest.some((t) => t.hostId === host.id)) {
        // Zugangsdaten aus dem Safe verwerfen, sobald kein Tab sie mehr braucht
        api.safeForget(host.id).catch(() => {});
        set((s) => ({ hosts: s.hosts.filter((h) => h.id !== host.id) }));
      }
      const nextActive =
        activeTabId === tabId ? (rest[Math.min(idx, rest.length - 1)]?.id ?? null) : activeTabId;
      set({ tabs: rest, activeTabId: nextActive });
    },

    setActive: (activeTabId) => set({ activeTabId }),
    setView: (tabId, view) => get().updateTab(tabId, { view }),
    updateTab: (tabId, patch) =>
      set((s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t)) })),

    openHostDialog: (host) => set({ hostDialog: { host } }),

    askSecret: (host, error) =>
      new Promise((resolve) =>
        set({
          secretReq: {
            host,
            error,
            resolve: (v) => {
              set({ secretReq: null });
              resolve(v);
            },
          },
        }),
      ),

    prompt: (opts) =>
      new Promise((resolve) =>
        set({
          promptReq: {
            confirmText: "OK",
            ...opts,
            resolve: (v) => {
              set({ promptReq: null });
              resolve(v);
            },
          },
        }),
      ),

    confirm: (opts) =>
      new Promise((resolve) =>
        set({
          confirmReq: {
            confirmText: "Bestätigen",
            ...opts,
            resolve: (ok) => {
              set({ confirmReq: null });
              resolve(ok);
            },
          },
        }),
      ),

    toast: (kind, text) => {
      const id = ++toastId;
      set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === "error" ? 6000 : 3500);
    },
  };
});
