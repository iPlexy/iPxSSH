import { Plus } from "lucide-react";
import { useStore } from "../store";
import { HostAvatar } from "./Sidebar";

export function Welcome() {
  const hosts = useStore((s) => s.hosts).filter((h) => !h.ephemeral);
  const openHost = useStore((s) => s.openHost);
  const openHostDialog = useStore((s) => s.openHostDialog);

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1>Verbinden</h1>
        <p className="lead">
          {hosts.length ? "Wähle einen Host oder lege einen neuen an." : "Lege deinen ersten Server an, um loszulegen."}
        </p>
        <div className="quick-grid">
          {hosts.slice(0, 8).map((h) => (
            <button key={h.id} className="quick-card" onClick={() => openHost(h)}>
              <div className="name">
                <HostAvatar host={h} />
                {h.name || h.host}
              </div>
              <div className="sub">
                {h.username}@{h.host}
              </div>
            </button>
          ))}
          <button className="quick-card" onClick={() => openHostDialog(null)} style={{ justifyContent: "center", alignItems: "center", color: "var(--text-2)" }}>
            <Plus size={18} />
            Neuer Host
          </button>
        </div>
        <div className="hints">
          <span><span className="kbd">Strg</span>+<span className="kbd">Shift</span>+<span className="kbd">N</span> Neuer Host</span>
          <span><span className="kbd">Strg</span>+<span className="kbd">Tab</span> Tab wechseln</span>
          <span><span className="kbd">Strg</span>+<span className="kbd">Shift</span>+<span className="kbd">W</span> Tab schließen</span>
        </div>
      </div>
    </div>
  );
}
