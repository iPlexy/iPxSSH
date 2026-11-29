import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type HostKeyPrompt } from "./api";
import { useStore } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TabBar } from "./components/TabBar";
import { Session } from "./components/Session";
import { Welcome } from "./components/Welcome";
import { Dialogs } from "./components/Dialogs";
import { Toasts } from "./components/Toasts";
import { SettingsDialog } from "./components/SettingsDialog";
import { KeysDialog } from "./components/KeysDialog";
import { checkForUpdate } from "./updater";

export default function App() {
  const tabs = useStore((s) => s.tabs);
  const activeTabId = useStore((s) => s.activeTabId);
  const loadHosts = useStore((s) => s.loadHosts);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const keysOpen = useStore((s) => s.keysDialog !== null);

  useEffect(() => {
    loadHosts().catch((e) => useStore.getState().toast("error", String(e)));
    useStore.getState().loadSettings().catch((e) => useStore.getState().toast("error", String(e)));
    const un = listen<HostKeyPrompt>("hostkey-verify", (e) =>
      useStore.setState((s) => ({ hostKeyQueue: [...s.hostKeyQueue, e.payload] })),
    );

    // vom PasswordSafe
    const takeSafe = async () => {
      for (const { host, view } of await api.safeTakePending()) {
        const s = useStore.getState();
        useStore.setState({ hosts: [...s.hosts, host] });
        s.openHost(host);
        if (view === "files") {
          const tabId = useStore.getState().activeTabId;
          if (tabId) s.setView(tabId, "files");
        }
      }
    };
    takeSafe().catch(() => {});
    if (!import.meta.env.DEV) setTimeout(() => checkForUpdate(), 3000);
    const unSafe = listen("safe-open", () => takeSafe().catch(() => {}));
    const unSafeErr = listen<string>("safe-error", (e) => useStore.getState().toast("error", e.payload));
    return () => {
      un.then((f) => f());
      unSafe.then((f) => f());
      unSafeErr.then((f) => f());
    };
  }, [loadHosts]);

  // Shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w" && s.activeTabId) {
        e.preventDefault();
        s.closeTab(s.activeTabId);
      } else if (e.ctrlKey && e.key === "Tab" && s.tabs.length > 1) {
        e.preventDefault();
        const i = s.tabs.findIndex((t) => t.id === s.activeTabId);
        const n = (i + (e.shiftKey ? -1 : 1) + s.tabs.length) % s.tabs.length;
        s.setActive(s.tabs[n].id);
      } else if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        s.setSettingsOpen(!s.settingsOpen);
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        s.openHostDialog(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="app">
      <Sidebar />
      <div className="main">
        {tabs.length > 0 && <TabBar />}
        {tabs.map((t) => (
          <Session key={t.id} tab={t} active={t.id === activeTabId} />
        ))}
        {(tabs.length === 0 || !activeTabId) && <Welcome />}
      </div>
      {settingsOpen && <SettingsDialog />}
      <Dialogs />
      {keysOpen && <KeysDialog />}
      <Toasts />
    </div>
  );
}
