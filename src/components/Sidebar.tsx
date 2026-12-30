import { Archive, FileOutput, History, LayoutDashboard, ListChecks, Settings as SettingsIcon, SlidersHorizontal, Sparkles } from "lucide-react";
import type { WorkspaceId } from "../api/types";
import { WORKSPACES } from "../api/types";
import { useApp } from "../store";

const ICONS: Record<WorkspaceId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  converter: FileOutput,
  optimizer: SlidersHorizontal,
  enhancer: Sparkles,
  archive: Archive,
  queue: ListChecks,
  history: History,
  settings: SettingsIcon,
};

export function Sidebar() {
  const settings = useApp((s) => s.settings)!;
  const workspace = useApp((s) => s.workspace);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const queue = useApp((s) => s.queue);
  const appInfo = useApp((s) => s.appInfo);
  const collapsed = settings.layout.sidebar_collapsed;

  const order = settings.layout.nav_order;
  const items = order
    .map((id) => WORKSPACES.find((w) => w.id === id))
    .filter((w): w is { id: WorkspaceId; label: string } => Boolean(w));
  const activeCount = queue.filter((t) => t.status === "running" || t.status === "queued").length;

  return (
    <nav className={`sidebar${collapsed ? " collapsed" : ""}`} aria-label="Main navigation">
      <div className="brand">
        <div className="brand-mark">F</div>
        {!collapsed && <span>FilePool</span>}
      </div>
      {items.map((w) => {
        const Icon = ICONS[w.id];
        return (
          <button
            key={w.id}
            className={`nav-item${workspace === w.id ? " active" : ""}${collapsed ? " collapsed" : ""}`}
            onClick={() => setWorkspace(w.id)}
            title={w.label}
          >
            <Icon size={17} />
            {!collapsed && <span>{w.label}</span>}
            {w.id === "queue" && activeCount > 0 && <span className="nav-count">{activeCount}</span>}
          </button>
        );
      })}
      <div className="nav-spacer" />
      <div className="nav-footer">
        {collapsed ? "v" : `v${appInfo?.version ?? "0.1.0"} · Offline`}
      </div>
    </nav>
  );
}
