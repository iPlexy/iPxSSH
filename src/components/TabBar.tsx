import { X } from "lucide-react";
import { useStore } from "../store";

export function TabBar() {
  const tabs = useStore((s) => s.tabs);
  const activeTabId = useStore((s) => s.activeTabId);
  const setActive = useStore((s) => s.setActive);
  const closeTab = useStore((s) => s.closeTab);
  const hosts = useStore((s) => s.hosts);

  return (
    <div className="tabbar">
      {tabs.map((t) => (
        <div
          key={t.id}
          className={`tab ${t.id === activeTabId ? "active" : ""}`}
          onMouseDown={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              closeTab(t.id);
            } else if (e.button === 0) setActive(t.id);
          }}
          title={t.error ?? t.title}
        >
          <div className="tab-icon">
            {(() => {
              const icon = hosts.find((h) => h.id === t.hostId)?.icon;
              return icon ? <img src={icon} alt="" draggable={false} /> : null;
            })()}
            <div className={`status-dot ${t.status}`} style={t.status === "connected" && t.color ? { background: t.color } : undefined} />
          </div>
          <span className="title">{t.title}</span>
          <button
            className="icon-btn"
            title="Schließen (Strg+Shift+W)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => closeTab(t.id)}
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
