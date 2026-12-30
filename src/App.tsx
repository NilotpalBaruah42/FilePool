import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ListChecks, Menu } from "lucide-react";
import { api } from "./api/client";
import { WORKSPACES } from "./api/types";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { useApp } from "./store";
import { findTheme, paletteCssVars, paletteFor } from "./themes";
import { ArchiveManager } from "./workspaces/ArchiveManager";
import { Converter } from "./workspaces/Converter";
import { Dashboard } from "./workspaces/Dashboard";
import { Enhancer } from "./workspaces/Enhancer";
import { HistoryView } from "./workspaces/HistoryView";
import { Optimizer } from "./workspaces/Optimizer";
import { QueueView } from "./workspaces/QueueView";
import { SettingsView } from "./workspaces/SettingsView";

export default function App({ onBackToSimple }: { onBackToSimple?: () => void }) {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const settings = useApp((s) => s.settings);
  const preview = useApp((s) => s.previewSettings);
  const workspace = useApp((s) => s.workspace);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const dragActive = useApp((s) => s.dragActive);
  const queue = useApp((s) => s.queue);
  const [bgUrl, setBgUrl] = useState("");
  const lastBgRef = useRef<string | null>(null);

  useEffect(() => {
    void useApp.getState().init();
  }, []);

  const eff = preview ?? settings;

  // Apply theme, typography and layout settings as CSS variables (live preview included).
  useEffect(() => {
    if (!eff) return;
    const root = document.documentElement;
    const theme = findTheme(eff);
    const pal = paletteFor(theme, eff.appearance.theme_variant);
    for (const [k, v] of Object.entries(paletteCssVars(pal))) root.style.setProperty(k, v);
    const a = eff.appearance;
    const t = eff.typography;
    const density = a.density === "compact" ? 0.85 : a.density === "spacious" ? 1.2 : 1;
    root.style.setProperty("--radius", `${a.corner_radius}px`);
    root.style.setProperty("--border-width", `${a.border_width}px`);
    root.style.setProperty("--shadow", String(a.shadow_intensity));
    root.style.setProperty("--density", String(density));
    root.style.setProperty("--font-family", `"${t.font_family}", "Segoe UI", sans-serif`);
    root.style.setProperty("--font-size", `${t.font_size}px`);
    root.style.setProperty("--font-weight", String(t.font_weight));
    root.style.setProperty("--mono-family", `"${t.mono_font_family}", "Cascadia Mono", monospace`);
    root.style.setProperty("--mono-size", `${t.mono_font_size}px`);
    root.style.setProperty("--ui-zoom", String(t.ui_scale / 100));
    root.style.setProperty("--sidebar-w", `${eff.layout.sidebar_collapsed ? 58 : eff.layout.sidebar_width}px`);
    root.dataset.reducedMotion = String(a.reduced_motion || !a.animations);
  }, [eff]);

  // Load the background image as a data URL through the backend (no network access).
  const bgPath = eff?.appearance.background_image ?? "";
  useEffect(() => {
    if (lastBgRef.current === bgPath) return;
    lastBgRef.current = bgPath;
    if (!bgPath) {
      setBgUrl("");
      return;
    }
    let cancelled = false;
    api
      .readImageDataUrl(bgPath)
      .then((url) => {
        if (!cancelled) setBgUrl(url);
      })
      .catch(() => {
        if (!cancelled) setBgUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [bgPath]);

  if (!ready) return <div className="loading">Loading FilePool…</div>;
  if (!settings) {
    return <div className="loading">{bootError ?? "FilePool could not start."}</div>;
  }

  const activeCount = queue.filter((t) => t.status === "queued" || t.status === "running").length;
  const title = WORKSPACES.find((w) => w.id === workspace)?.label ?? "FilePool";

  return (
    <div className="app">
      {bgUrl && eff && (
        <div
          className="app-bg"
          style={{ backgroundImage: `url(${bgUrl})`, opacity: eff.appearance.background_opacity / 100 }}
        />
      )}
      {!settings.layout.sidebar_hidden && <Sidebar />}
      <div className="main">
        <header className="topbar">
          {onBackToSimple && (
            <button className="btn small" onClick={onBackToSimple} title="Go back to the simple screen">
              <ArrowLeft size={14} /> Back to simple
            </button>
          )}
          {settings.layout.sidebar_hidden && (
            <button
              className="icon-btn"
              title="Show sidebar"
              onClick={() => void useApp.getState().saveSettings({ ...settings, layout: { ...settings.layout, sidebar_hidden: false } })}
            >
              <Menu size={17} />
            </button>
          )}
          <h1>{title}</h1>
          <div className="spacer" />
          {activeCount > 0 && (
            <button className="btn small" onClick={() => setWorkspace("queue")} title="Open the processing queue">
              <ListChecks size={14} /> {activeCount} active
            </button>
          )}
        </header>
        <div className="content">
          <WorkspaceView workspace={workspace} />
        </div>
      </div>
      {dragActive && <div className="drag-overlay">Drop files to add them</div>}
      <Toasts />
    </div>
  );
}

function WorkspaceView({ workspace }: { workspace: string }) {
  switch (workspace) {
    case "converter":
      return <Converter />;
    case "optimizer":
      return <Optimizer />;
    case "enhancer":
      return <Enhancer />;
    case "archive":
      return <ArchiveManager />;
    case "queue":
      return <QueueView />;
    case "history":
      return <HistoryView />;
    case "settings":
      return <SettingsView />;
    default:
      return <Dashboard />;
  }
}
