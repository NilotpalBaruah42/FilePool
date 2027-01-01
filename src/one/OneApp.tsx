// FilePool one-window app: one header, main page, task screens, tool screens, and dialogs over the window.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Sun } from "lucide-react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api } from "../api/client";
import type { Capabilities, FileEntry, Palette } from "../api/types";
import { ARCHIVE_EXTS } from "../api/types";
import { useApp } from "../store";
import { findTheme, paletteFor } from "../themes";
import { Notice } from "./common";
import { ThemeDialog } from "./dialogs";
import { Home } from "./Home";
import { DoneScreen, WorkingScreen } from "./RunScreens";
import { SettingsDialog } from "./SettingsDialog";
import { TaskScreen } from "./TaskScreen";
import { HistoryScreen, QueueScreen, ToolScreen } from "./Tools";
import { TASK_TITLES, TOOL_NAMES, type TaskId } from "./model";
import "./one.css";

/** Maps the active theme palette to the FilePool design tokens. */
function themeVars(p: Palette): CSSProperties {
  return {
    "--fp-bg": p.bg,
    "--fp-surface": p.panel,
    "--fp-surface-2": p.elevated,
    "--fp-text": p.text,
    "--fp-muted": p.text_secondary,
    "--fp-border": p.border,
    "--fp-border-strong": `color-mix(in srgb, ${p.border} 55%, ${p.text})`,
    "--fp-primary": p.accent,
    "--fp-primary-hover": `color-mix(in srgb, ${p.accent} 82%, #000)`,
    "--fp-on-primary": p.accent_text,
    "--fp-primary-soft": p.selection,
    "--fp-success": p.success,
    "--fp-warning": p.warning,
    "--fp-warning-bg": `color-mix(in srgb, ${p.warning} 14%, ${p.panel})`,
    "--fp-error": p.error,
    "--fp-error-bg": `color-mix(in srgb, ${p.error} 10%, ${p.panel})`,
    "--fp-scrim": `color-mix(in srgb, ${p.text} 45%, transparent)`,
  } as CSSProperties;
}

function taskEnabled(task: TaskId, files: FileEntry[], caps: Capabilities | null): boolean {
  if (!caps || files.length === 0) return false;
  const real = files.filter((f) => !f.is_dir);
  if (task === "convert") return real.some((f) => (caps.conversions[f.ext] ?? []).length > 0);
  if (task === "optimize") return real.some((f) => caps.optimize_kinds.includes(f.kind));
  if (task === "enhance") return real.some((f) => caps.enhance_kinds.includes(f.kind));
  if (task === "archive") {
    const unzip = files.every((f) => !f.is_dir && ARCHIVE_EXTS.includes(f.ext));
    return unzip ? files.length > 0 : true;
  }
  return false;
}

export function OneApp() {
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const settings = useApp((s) => s.settings);
  const preview = useApp((s) => s.previewSettings);
  const capabilities = useApp((s) => s.capabilities);
  const screen = useApp((s) => s.screen);
  const run = useApp((s) => s.run);
  const message = useApp((s) => s.message);
  const clearMessage = useApp((s) => s.clearMessage);
  const pendingTask = useApp((s) => s.pendingTask);
  const clearPendingTask = useApp((s) => s.clearPendingTask);
  const navigate = useApp((s) => s.navigate);
  const clearRun = useApp((s) => s.clearRun);
  const settingsOpen = useApp((s) => s.settingsOpen);

  const [themeOpen, setThemeOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [bgUrl, setBgUrl] = useState("");
  const lastBg = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef(0);

  useEffect(() => {
    void useApp.getState().init();
  }, []);

  // Apply the chosen theme, typography and motion to the whole app (live preview included).
  const eff = preview ?? settings;
  const appStyle = useMemo(() => {
    if (!eff) return undefined;
    const theme = findTheme(eff);
    const pal = paletteFor(theme, eff.appearance.theme_variant);
    const t = eff.typography;
    return {
      ...themeVars(pal),
      "--fp-font": `"${t.font_family}", "Segoe UI", system-ui, sans-serif`,
      "--fp-font-size": `${t.font_size}px`,
      "--fp-font-weight": String(t.font_weight),
      "--fp-mono": `"${t.mono_font_family}", "Cascadia Mono", monospace`,
      "--fp-mono-size": `${t.mono_font_size}px`,
      zoom: t.ui_scale / 100,
      height: `${100 / (t.ui_scale / 100)}vh`,
    } as CSSProperties;
  }, [eff]);

  const reducedMotion = eff ? eff.appearance.reduced_motion || !eff.appearance.animations : false;

  // Background image (read through the backend; no network).
  const bgPath = eff?.appearance.background_image ?? "";
  useEffect(() => {
    if (lastBg.current === bgPath) return;
    lastBg.current = bgPath;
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

  // Files dropped anywhere go to the open tool's list, or to the main list.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") setDragOver(true);
        else if (p.type === "leave") setDragOver(false);
        else if (p.type === "drop") {
          setDragOver(false);
          void useApp.getState().dropPaths(p.paths);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // Drag and drop is optional; Add files still works.
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // A right-click action from Explorer opens with the matching task ready.
  useEffect(() => {
    if (!pendingTask || !ready || !settings || !capabilities) return;
    const task = pendingTask;
    const files = useApp.getState().topFiles;
    clearPendingTask();
    if (taskEnabled(task, files, capabilities)) navigate({ kind: "task", task });
    else if (task === "archive" && files.length > 0) navigate({ kind: "task", task: "archive" });
  }, [pendingTask, ready, settings, capabilities, clearPendingTask, navigate]);

  // Keep the scroll place when Back returns to the main page.
  const showHome = !run && screen.kind === "home";
  useEffect(() => {
    if (showHome && scrollRef.current) {
      const el = scrollRef.current;
      el.scrollTop = savedScroll.current;
    }
  }, [showHome, screen.kind, run]);

  if (!ready) {
    return (
      <div className="fp-app fp-loading" style={appStyle}>
        <div>Loading FilePool…</div>
      </div>
    );
  }
  if (!settings || !capabilities) {
    return (
      <div className="fp-app fp-loading" style={appStyle}>
        <div>{bootError ?? "FilePool could not start."}</div>
      </div>
    );
  }

  const backHome = () => {
    if (run) clearRun();
    navigate({ kind: "home" });
  };

  const showBack = !showHome;
  let crumb = "";
  if (run) {
    if (run.origin.kind === "task") crumb = `/ ${TASK_TITLES[run.origin.task]}`;
    else crumb = `/ ${TOOL_NAMES[run.origin.tool]}`;
  } else if (screen.kind === "task") crumb = `/ ${TASK_TITLES[screen.task]}`;
  else if (screen.kind === "tool") crumb = `/ ${TOOL_NAMES[screen.tool]}`;
  else if (screen.kind === "queue") crumb = "/ Queue";
  else if (screen.kind === "history") crumb = "/ History";

  const bgOpacity = eff ? eff.appearance.background_opacity / 100 : 0;

  return (
    <div className="fp-app" style={appStyle} data-reduced={reducedMotion ? "true" : "false"} data-zoom={eff ? String(eff.typography.ui_scale / 100) : "1"}>
      {bgUrl && eff && <div className="fp-app-bg" style={{ backgroundImage: `url(${bgUrl})`, opacity: bgOpacity }} aria-hidden="true" />}
      <header className="fp-header">
        <div className="fp-header-left">
          {showBack && (
            <button className="fp-btn fp-btn-secondary fp-btn-sm fp-back-btn" onClick={backHome} title="Back to the main page">
              <ArrowLeft size={15} /> Back
            </button>
          )}
          <span className="fp-brand">FilePool</span>
          {crumb ? <span className="fp-crumb">{crumb}</span> : <span className="fp-tagline">Files stay on this PC</span>}
        </div>
        <div className="fp-header-actions">
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => setThemeOpen(true)}>
            <Sun size={15} /> Theme
          </button>
        </div>
      </header>

      <div
        className="fp-scroll"
        ref={scrollRef}
        onScroll={(e) => {
          if (showHome) savedScroll.current = e.currentTarget.scrollTop;
        }}
      >
        <main className="fp-body">
          {message && (
            <Notice kind={message.kind} actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={clearMessage}>Close</button>}>
              {message.text}
            </Notice>
          )}
          {run ? (
            run.stage === "working" ? (
              <WorkingScreen />
            ) : (
              <DoneScreen />
            )
          ) : screen.kind === "home" ? (
            <Home />
          ) : screen.kind === "task" ? (
            <TaskScreen task={screen.task} />
          ) : screen.kind === "tool" ? (
            <ToolScreen tool={screen.tool} />
          ) : screen.kind === "queue" ? (
            <QueueScreen />
          ) : (
            <HistoryScreen />
          )}
        </main>
      </div>

      {dragOver && (
        <div className="fp-drop-overlay" aria-hidden="true">
          Drop files to add them
        </div>
      )}

      {settingsOpen && <SettingsDialog />}
      {themeOpen && settings && <ThemeDialog onClose={() => setThemeOpen(false)} />}
    </div>
  );
}

