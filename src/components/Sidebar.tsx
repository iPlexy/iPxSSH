import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, KeyRound, Pencil, Plus, Search, Settings, Terminal, Trash2 } from "lucide-react";
import type { Host } from "../api";
import { useStore } from "../store";

export function HostAvatar({ host, size = 30 }: { host: Pick<Host, "name" | "host" | "color" | "icon">; size?: number }) {
  const label = (host.name || host.host || "?").slice(0, 2).toUpperCase();
  const dims = { width: size, height: size, borderRadius: Math.round(size * 0.27), fontSize: Math.round(size * 0.4) };
  if (host.icon) {
    return (
      <div className="avatar has-icon" style={dims}>
        <img src={host.icon} alt="" draggable={false} />
      </div>
    );
  }
  const tint = host.color ? { background: host.color + "26", color: host.color, borderColor: host.color + "55" } : {};
  return (
    <div className="avatar" style={{ ...dims, ...tint }}>
      {label}
    </div>
  );
}

export function Sidebar() {
  const allHosts = useStore((s) => s.hosts);
  const hosts = useMemo(() => allHosts.filter((h) => !h.ephemeral), [allHosts]);
  const tabs = useStore((s) => s.tabs);
  const openHost = useStore((s) => s.openHost);
  const openHostDialog = useStore((s) => s.openHostDialog);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = hosts.filter(
      (h) =>
        !needle ||
        [h.name, h.host, h.username, h.group].some((v) => v.toLowerCase().includes(needle)),
    );
    const map = new Map<string, Host[]>();
    for (const h of filtered.sort((a, b) => a.name.localeCompare(b.name))) {
      const g = h.group.trim();
      map.set(g, [...(map.get(g) ?? []), h]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [hosts, q]);

  const live = new Set(tabs.filter((t) => t.status === "connected").map((t) => t.hostId));

  const remove = async (h: Host) => {
    const s = useStore.getState();
    const ok = await s.confirm({
      title: "Host löschen?",
      message: `„${h.name}“ und das gespeicherte Passwort werden entfernt.`,
      confirmText: "Löschen",
      danger: true,
    });
    if (ok) s.deleteHost(h.id).catch((e) => s.toast("error", String(e)));
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <Terminal size={15} strokeWidth={2.5} />
        </div>
        iPxSSH
        <small>v0.1</small>
      </div>

      <div className="sidebar-search">
        <div className="search-wrap">
          <Search size={14} />
          <input className="input" placeholder="Hosts suchen…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="icon-btn" style={{ width: 30, height: 30 }} title="Neuer Host (Strg+Shift+N)" onClick={() => openHostDialog(null)}>
          <Plus size={17} />
        </button>
      </div>

      <div className="host-list">
        {hosts.length === 0 && (
          <div className="sidebar-empty">
            Noch keine Hosts.
            <br />
            <button className="btn primary" style={{ marginTop: 12 }} onClick={() => openHostDialog(null)}>
              <Plus size={15} /> Host hinzufügen
            </button>
          </div>
        )}
        {groups.map(([group, list]) => {
          const key = group || "__none";
          const isCollapsed = collapsed[key];
          return (
            <div key={key}>
              {(groups.length > 1 || group) && (
                <div className="group-label" style={{ cursor: "pointer" }} onClick={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}>
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  {group || "Ohne Gruppe"}
                  <span>{list.length}</span>
                </div>
              )}
              {!isCollapsed &&
                list.map((h) => (
                  <div key={h.id} className="host-item" onDoubleClick={() => openHost(h)} title="Doppelklick zum Verbinden">
                    <HostAvatar host={h} />
                    <div className="meta">
                      <div className="name">{h.name || h.host}</div>
                      <div className="sub">
                        {h.username}@{h.host}
                        {h.port !== 22 ? `:${h.port}` : ""}
                      </div>
                    </div>
                    {live.has(h.id) && <div className="live" title="Verbunden" />}
                    <div className="actions">
                      <button className="icon-btn" title="Bearbeiten" onClick={(e) => { e.stopPropagation(); openHostDialog(h); }}>
                        <Pencil size={14} />
                      </button>
                      <button className="icon-btn" title="Löschen" onClick={(e) => { e.stopPropagation(); remove(h); }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          );
        })}
      </div>

      <div className="sidebar-foot">
        <button className="btn ghost" onClick={() => useStore.getState().setSettingsOpen(true)} title="Einstellungen (Strg+,)">
          <Settings size={15} /> Einstellungen
        </button>
        <button className="btn ghost" style={{ flex: "0 0 auto" }} onClick={() => useStore.getState().openKeys()} title="SSH-Schlüssel verwalten / erzeugen">
          <KeyRound size={15} /> Schlüssel
        </button>
      </div>
    </aside>
  );
}
