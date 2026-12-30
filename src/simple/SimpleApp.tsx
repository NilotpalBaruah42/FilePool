// Simple main window: drop files, pick a plain task, pick a plain result, done.
// All old sections and settings live in the separate Advanced window (label "advanced").
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Download,
  File as FileIcon,
  FolderOpen,
  Image as ImageIcon,
  Minus,
  Moon,
  Music,
  Palette as PaletteIcon,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api, errorText } from "../api/client";
import { ARCHIVE_EXTS } from "../api/types";
import type { Capabilities, FileEntry, FileKind, JobRequest, Operation, Palette, Settings, TaskItem } from "../api/types";
import { pickFiles } from "../components/ui";
import { allThemes, findTheme, paletteFor } from "../themes";
import { basename, formatBytes, makeId, plainTargetLabel, supportsTarget, targetOptions } from "../utils";
import "./simple.css";

type TaskId = "convert" | "optimize" | "enhance" | "archive";
type Stage = "home" | "task" | "working" | "done";

/** What the last run used, so a failed file can be retried. Never holds a password. */
interface LastRun {
  operation: Operation;
  output_dir: string | null;
  overwrite: boolean;
}

const TASK_TITLES: Record<TaskId, string> = {
  convert: "Change format",
  optimize: "Make smaller",
  enhance: "Improve quality",
  archive: "Zip / Unzip",
};

function fileKindIcon(kind: FileKind) {
  switch (kind) {
    case "image":
      return <ImageIcon size={15} />;
    case "video":
      return <Play size={15} />;
    case "audio":
      return <Music size={15} />;
    case "archive":
      return <Archive size={15} />;
    default:
      return <FileIcon size={15} />;
  }
}

/** Turns a backend error into a short plain sentence. */
function plainError(raw: string | null | undefined): string {
  const t = (raw ?? "").toLowerCase();
  if (/password|encrypt|decrypt/.test(t)) return "This file is locked. It needs the right password.";
  if (/libreoffice|soffice/.test(t)) return "This file needs LibreOffice. Install it, then try again.";
  if (/no such file|not found|does not exist|cannot find/.test(t)) return "FilePool could not find this file.";
  if (/corrupt|invalid|damaged|truncat|unsupported format/.test(t)) return "This file looks damaged or is not supported.";
  if (/larger|bigger|not smaller|no gain|already smaller|no space saved/.test(t)) return "FilePool could not make this file smaller.";
  return "FilePool could not finish this file.";
}

function needsLibreOffice(kind: FileKind): boolean {
  return kind === "document" || kind === "spreadsheet" || kind === "presentation";
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Maps an Explorer right-click action to a task tile. */
function actionTask(action: string): TaskId | null {
  switch (action) {
    case "convert":
      return "convert";
    case "optimize":
      return "optimize";
    case "enhance":
      return "enhance";
    case "archive_create":
    case "archive_extract":
    case "archive_test":
      return "archive";
    default:
      return null;
  }
}

/** Maps the active theme palette to the simple screen CSS variables. */
function simpleThemeVars(p: Palette): CSSProperties {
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
    "--fp-accent": p.selection,
    "--fp-success": p.success,
    "--fp-warning": p.warning,
    "--fp-warning-bg": `color-mix(in srgb, ${p.warning} 14%, ${p.panel})`,
    "--fp-error": p.error,
    "--fp-error-bg": `color-mix(in srgb, ${p.error} 10%, ${p.panel})`,
    "--fp-shadow-sm": `0 1px 2px color-mix(in srgb, ${p.text} 8%, transparent)`,
    "--fp-shadow-md": `0 12px 32px color-mix(in srgb, ${p.text} 18%, transparent)`,
  } as CSSProperties;
}

export function SimpleApp({ onOpenAdvanced }: { onOpenAdvanced: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [stage, setStage] = useState<Stage>("home");
  const [task, setTask] = useState<TaskId | null>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [checking, setChecking] = useState(false);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [liveTasks, setLiveTasks] = useState<TaskItem[]>([]);
  const [resultTasks, setResultTasks] = useState<TaskItem[]>([]);
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pwError, setPwError] = useState("");
  const [themeOpen, setThemeOpen] = useState(false);
  const [pendingTask, setPendingTask] = useState<TaskId | null>(null);

  const loadBasics = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api.getSettings(), api.getCapabilities()]);
      setSettings(s);
      setCapabilities(c);
    } catch (e) {
      setNotice(errorText(e));
    }
  }, []);

  useEffect(() => {
    void loadBasics();
  }, [loadBasics]);

  const refreshCapabilities = useCallback(async () => {
    setChecking(true);
    try {
      setCapabilities(await api.getCapabilities());
    } catch {
      // Keep the previous list; the user can try again.
    } finally {
      setChecking(false);
    }
  }, []);

  const addPaths = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    try {
      const found = await api.inspectPaths(paths);
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.path.toLowerCase()));
        const next = [...prev];
        for (const e of found) {
          const key = e.path.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(e);
        }
        return next;
      });
      setNotice(null);
    } catch (e) {
      setNotice(`FilePool could not read the files you chose: ${errorText(e)}`);
    }
  }, []);

  // Files and actions from the Explorer right-click menu.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    const pull = async () => {
      try {
        const actions = await api.takeCliActions();
        let wanted: TaskId | null = null;
        for (const a of actions) {
          if (a.paths.length > 0) await addPaths(a.paths);
          if (!wanted) wanted = actionTask(a.action);
        }
        if (wanted) setPendingTask(wanted);
      } catch {
        // Ignore; the user can still drop files or use Add files.
      }
    };
    void listen("cli://action", () => void pull())
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // Optional.
      });
    void pull();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [addPaths]);

  // Dropping files anywhere in the simple window adds them.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") {
          setDragOver(true);
        } else if (p.type === "leave") {
          setDragOver(false);
        } else if (p.type === "drop") {
          setDragOver(false);
          void addPaths(p.paths);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // Drag and drop is optional; the Add files button still works.
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [addPaths]);

  const pickAdd = useCallback(async () => {
    const paths = await pickFiles("Choose files");
    await addPaths(paths);
  }, [addPaths]);

  const removeEntry = (path: string) => setEntries((prev) => prev.filter((e) => e.path !== path));

  const conversions = useMemo(() => capabilities?.conversions ?? {}, [capabilities]);
  const convertibles = useMemo(
    () => entries.filter((e) => !e.is_dir && (conversions[e.ext] ?? []).length > 0),
    [entries, conversions],
  );
  const optKinds = capabilities?.optimize_kinds ?? [];
  const enhKinds = capabilities?.enhance_kinds ?? [];
  const optFiles = useMemo(() => entries.filter((e) => !e.is_dir && optKinds.includes(e.kind)), [entries, optKinds]);
  const enhFiles = useMemo(() => entries.filter((e) => !e.is_dir && enhKinds.includes(e.kind)), [entries, enhKinds]);
  const archiveMode: "zip" | "unzip" =
    entries.length > 0 && entries.every((e) => !e.is_dir && ARCHIVE_EXTS.includes(e.ext)) ? "unzip" : "zip";

  const enabled: Record<TaskId, boolean> = {
    convert: convertibles.length > 0,
    optimize: optFiles.length > 0,
    enhance: enhFiles.length > 0,
    archive: entries.length > 0,
  };

  const targets = useMemo(() => targetOptions(convertibles, conversions), [convertibles, conversions]);

  // If a file is removed, go back to the start when nothing is left.
  useEffect(() => {
    if (entries.length === 0 && stage !== "home") {
      setStage("home");
      setTask(null);
    }
  }, [entries.length, stage]);

  const backToTasks = () => {
    setStage("home");
    setTask(null);
    setNotice(null);
    setTarget("");
  };

  const pickTask = (id: TaskId) => {
    if (!settings || !enabled[id]) return;
    setNotice(null);
    setTarget("");
    if (id === "convert") {
      const first = convertibles[0];
      const c = settings.conversion;
      let preferred = "";
      if (first?.kind === "image") preferred = c.image_format;
      else if (first?.kind === "audio") preferred = c.audio_format;
      else if (first?.kind === "video") preferred = c.video_format;
      else if (first?.kind === "document" || first?.kind === "pdf" || first?.kind === "spreadsheet") preferred = c.document_format;
      setTarget(targets.includes(preferred) ? preferred : (targets[0] ?? ""));
    }
    setTask(id);
    setStage("task");
  };

  // A right-click action (for example "Convert with FilePool") jumps to that task.
  useEffect(() => {
    if (!pendingTask || entries.length === 0 || !settings || !capabilities) return;
    const id = pendingTask;
    setPendingTask(null);
    if (enabled[id]) pickTask(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTask, entries, settings, capabilities]);

  // Supported and skipped files for the chosen task.
  const supported = useMemo(() => {
    if (!task) return [];
    if (task === "convert") return entries.filter((e) => supportsTarget(e, target, conversions));
    if (task === "optimize") return optFiles;
    if (task === "enhance") return enhFiles;
    return archiveMode === "unzip" ? entries.filter((e) => !e.is_dir && ARCHIVE_EXTS.includes(e.ext)) : entries;
  }, [task, entries, target, conversions, optFiles, enhFiles, archiveMode]);

  const skipped = useMemo(
    () => entries.filter((e) => !supported.includes(e)),
    [entries, supported],
  );

  // Word/Excel/PowerPoint files that need LibreOffice and have no other target.
  const engines = capabilities?.engines;
  const officeNeeded = useMemo(
    () =>
      task === "convert" && engines && !engines.libreoffice_available
        ? entries.filter((e) => !e.is_dir && needsLibreOffice(e.kind) && (conversions[e.ext] ?? []).length === 0)
        : [],
    [task, engines, entries, conversions],
  );
  const loDep = engines?.dependencies.find((d) => d.id === "libreoffice");

  const outputDir = settings?.file_handling.default_output_dir.trim() || null;

  // Theme: the simple screen uses the selected built-in/custom theme and dark or light mode.
  const activeTheme = useMemo(() => (settings ? findTheme(settings) : null), [settings]);
  const themePalette = useMemo(
    () => (activeTheme && settings ? paletteFor(activeTheme, settings.appearance.theme_variant) : null),
    [activeTheme, settings],
  );
  const themeChoices = useMemo(() => allThemes(settings?.custom_themes ?? []), [settings]);
  const themeStyle = themePalette ? simpleThemeVars(themePalette) : undefined;
  const saveLook = async (themeId: string, variant: "dark" | "light") => {
    if (!settings) return;
    const next = { ...settings, appearance: { ...settings.appearance, theme_id: themeId, theme_variant: variant } };
    setSettings(next);
    try {
      setSettings(await api.saveSettings(next));
    } catch (e) {
      setNotice(errorText(e));
    }
  };

  const buildRequest = (singleInput?: string): JobRequest | null => {
    if (!task || !settings || supported.length === 0) return null;
    let operation: Operation;
    let inputs = supported.map((f) => f.path);
    let overwrite = settings.file_handling.overwrite_existing;

    if (task === "convert") {
      if (!target) return null;
      operation = { type: "convert", target };
    } else if (task === "optimize") {
      const preset = settings.compression.preset && settings.compression.preset !== "custom" ? settings.compression.preset : "balanced";
      operation = { type: "optimize", preset, pdf_remove_metadata: settings.compression.pdf_remove_metadata };
    } else if (task === "enhance") {
      operation = {
        type: "enhance",
        mode: "quality",
        scale_percent: settings.enhancement.scale_percent,
        filter: settings.enhancement.filter,
        image_quality: settings.enhancement.image_quality,
      };
    } else if (archiveMode === "unzip") {
      operation = {
        type: "archive_extract",
        password: null,
        destination: null,
        subfolder: settings.archive.extract_mode !== "here",
        limits: {
          max_entries: settings.archive.max_entries,
          max_total_bytes: settings.archive.max_total_mb * 1024 * 1024,
          max_ratio: settings.archive.max_ratio,
          max_depth: settings.archive.max_depth,
          max_memory_kb: 512 * 1024,
        },
      };
      overwrite = settings.archive.overwrite;
    } else {
      operation = {
        type: "archive_create",
        format: settings.archive.default_format || "zip",
        password: null,
        level: settings.archive.compression_level,
        archive_name: null,
      };
    }

    if (singleInput) inputs = [singleInput];
    return { id: makeId(), operation, inputs, output_dir: outputDir, overwrite };
  };

  const runRequest = async (request: JobRequest) => {
    setBusy(true);
    setNotice(null);
    try {
      const ids = await api.enqueueJobs(request);
      setLastRun({ operation: request.operation, output_dir: request.output_dir, overwrite: request.overwrite });
      setActiveIds(ids);
      setLiveTasks([]);
      setResultTasks([]);
      setStage("working");
    } catch (e) {
      setNotice(plainError(errorText(e)));
    } finally {
      setBusy(false);
    }
  };

  const start = async (password?: string) => {
    // Locked archives ask for the password first, before any work starts.
    if (task === "archive" && archiveMode === "unzip" && !password) {
      for (const f of supported) {
        try {
          await api.listArchive(f.path, null);
        } catch (e) {
          if (/password|encrypt/i.test(errorText(e))) {
            setPw("");
            setPwError("");
            setPwOpen(true);
            return;
          }
        }
      }
    }
    const request = buildRequest();
    if (!request) return;
    if (password && request.operation.type === "archive_extract") {
      request.operation = { ...request.operation, password };
    }
    await runRequest(request);
  };

  const unlock = async () => {
    if (!pw) {
      setPwError("Type the password first.");
      return;
    }
    for (const f of supported) {
      try {
        await api.listArchive(f.path, pw);
      } catch (e) {
        if (/password|encrypt/i.test(errorText(e))) {
          setPwError("That password did not work. Try again.");
          return;
        }
        // Other errors (for example a damaged file) are shown later by the task itself.
      }
    }
    setPwOpen(false);
    setPwError("");
    await start(pw);
    setPw("");
  };

  // Watch the tasks of the current run until all are finished.
  useEffect(() => {
    if (stage !== "working" || activeIds.length === 0) return;
    let stopped = false;
    const poll = async () => {
      try {
        const queue = await api.getQueue();
        if (stopped) return;
        const mine = queue.filter((t) => activeIds.includes(t.id));
        setLiveTasks(mine);
        const allDone = mine.length === activeIds.length && mine.every((t) => ["done", "failed", "cancelled"].includes(t.status));
        if (allDone) {
          setResultTasks(mine);
          setStage("done");
        }
      } catch {
        // Try again on the next tick.
      }
    };
    void poll();
    const handle = window.setInterval(() => void poll(), 500);
    return () => {
      stopped = true;
      window.clearInterval(handle);
    };
  }, [stage, activeIds]);

  const cancelRun = async () => {
    for (const id of activeIds) {
      try {
        await api.cancelTask(id);
      } catch {
        // The task may already be finished.
      }
    }
  };

  const retry = async (input: string) => {
    if (!lastRun) return;
    if (lastRun.operation.type === "archive_extract") {
      // Locked archives may need the password again.
      setStage("task");
      return;
    }
    const request: JobRequest = {
      id: makeId(),
      operation: lastRun.operation,
      inputs: [input],
      output_dir: lastRun.output_dir,
      overwrite: lastRun.overwrite,
    };
    await runRequest(request);
  };

  const resetAll = () => {
    setEntries([]);
    setStage("home");
    setTask(null);
    setTarget("");
    setNotice(null);
    setResultTasks([]);
    setLiveTasks([]);
    setActiveIds([]);
    setLastRun(null);
  };

  if (!settings || !capabilities) {
    return (
      <div className="fp-app fp-loading" style={themeStyle}>
        <div>Loading FilePool…</div>
        {notice && <div className="fp-muted">{notice}</div>}
      </div>
    );
  }

  // ---- labels for the chosen task -------------------------------------------------
  let startLabel = "Start";
  if (task === "convert") {
    startLabel =
      supported.length === entries.length
        ? `Convert ${supported.length} ${plural(supported.length, "file", "files")}`
        : `Convert ${supported.length} of ${entries.length} files`;
  } else if (task === "archive") {
    startLabel =
      archiveMode === "unzip"
        ? `Unzip ${supported.length} ${plural(supported.length, "file", "files")}`
        : `Zip ${entries.length} ${plural(entries.length, "item", "items")}`;
  } else if (task === "optimize" || task === "enhance") {
    startLabel = "Start";
  }

  const taskHeading =
    task === "convert"
      ? "Convert to what?"
      : task === "optimize"
        ? "Make these files smaller?"
        : task === "enhance"
          ? "Improve these files?"
          : archiveMode === "unzip"
            ? "Unzip these files?"
            : "Zip these files?";

  const taskSubtitle =
    task === "convert"
      ? "Pick the result you want. New files go next to your old ones."
      : task === "optimize"
        ? "FilePool will make the supported files smaller and keep the originals."
        : task === "enhance"
          ? "FilePool will improve the photos and videos it can and keep the originals."
          : archiveMode === "unzip"
            ? "FilePool will unpack each archive into its own folder next to it."
            : `FilePool will pack your files into one .${settings.archive.default_format || "zip"} file.`;

  const total = liveTasks.length || activeIds.length || supported.length || 1;
  const finishedCount = liveTasks.filter((t) => ["done", "failed", "cancelled"].includes(t.status)).length;
  const currentNumber = Math.min(finishedCount + 1, total);
  const progress =
    liveTasks.length > 0
      ? Math.round(liveTasks.reduce((acc, t) => acc + (t.status === "done" ? 100 : Math.max(0, Math.min(100, t.progress))), 0) / liveTasks.length)
      : 0;

  const doneRows: { key: string; name: string; output: string | null; ok: boolean; reason: string; input: string }[] = [];
  for (const t of resultTasks) {
    const input = t.inputs[0] ?? "";
    if (t.status === "done") {
      const outputs = t.outputs.length > 0 ? t.outputs : [""];
      outputs.forEach((o, i) => {
        doneRows.push({
          key: `${t.id}-${i}`,
          name: o ? basename(o) : t.title,
          output: o || null,
          ok: true,
          reason: "",
          input,
        });
      });
    } else {
      doneRows.push({
        key: t.id,
        name: input ? basename(input) : t.title,
        output: null,
        ok: false,
        reason: t.status === "cancelled" ? "Cancelled." : plainError(t.error ?? t.message),
        input,
      });
    }
  }
  const okCount = doneRows.filter((r) => r.ok).length;
  const failCount = doneRows.filter((r) => !r.ok).length;
  const doneHeading =
    failCount === 0
      ? `${okCount} ${plural(okCount, "file", "files")} ready.`
      : okCount === 0
        ? "FilePool could not finish these files."
        : `${okCount} of ${doneRows.length} files ready.`;
  const showAddRow = stage === "home" || stage === "task";

  const tiles: { id: TaskId; title: string; desc: string; icon: typeof ArrowRight; on: boolean }[] = [
    { id: "convert", title: "Convert", desc: "Change to another format", icon: ArrowRight, on: enabled.convert },
    { id: "optimize", title: "Make smaller", desc: "Make the file weigh less", icon: Minus, on: enabled.optimize },
    { id: "enhance", title: "Improve quality", desc: "Make photos and videos look better", icon: Sparkles, on: enabled.enhance },
    { id: "archive", title: "Zip / Unzip", desc: "Pack files into one, or open a zip", icon: Archive, on: enabled.archive },
  ];
  const shownTiles = entries.length === 0 ? tiles : tiles.filter((t) => t.on);

  return (
    <div className={`fp-app${dragOver ? " fp-drag-over" : ""}`} style={themeStyle}>
      <header className="fp-header">
        <div className="fp-brand-wrap">
          <span className="fp-brand">FilePool</span>
          <span className="fp-tagline">Files stay on this PC</span>
        </div>
        <div className="fp-header-actions">
          <button className="fp-btn fp-btn-sm fp-btn-secondary" onClick={() => setThemeOpen(true)}>
            <PaletteIcon size={15} /> Theme
          </button>
          <button className="fp-btn fp-btn-sm fp-btn-secondary" onClick={onOpenAdvanced}>
            <SlidersHorizontal size={15} /> Advanced
          </button>
        </div>
      </header>

      <main className="fp-body">
        {entries.length > 0 && (
          <div className="fp-tray" aria-label="Your files">
            <span className="fp-caption">YOUR FILES</span>
            <div className="fp-chips">
              {entries.map((e) => (
                <span className="fp-chip" key={e.path} title={e.path}>
                  {fileKindIcon(e.kind)}
                  <span className="fp-chip-name">{e.name}</span>
                  <span className="fp-chip-size">{e.is_dir ? "Folder" : formatBytes(e.size)}</span>
                  {showAddRow && (
                    <button className="fp-chip-x" aria-label={`Remove ${e.name}`} onClick={() => removeEntry(e.path)}>
                      <X size={14} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <span className="fp-tray-spacer" />
            {showAddRow && (
              <button className="fp-btn fp-btn-sm fp-btn-secondary" onClick={() => void pickAdd()}>
                <Plus size={15} /> Add files
              </button>
            )}
          </div>
        )}

        {notice && (
          <div className="fp-notice fp-notice-error" role="alert">
            <AlertTriangle size={18} />
            <span>{notice}</span>
          </div>
        )}

        {/* S1 · Home, no files */}
        {stage === "home" && entries.length === 0 && (
          <>
            <section className="fp-drop" aria-label="Drop files to start">
              <Upload size={34} className="fp-drop-icon" />
              <h1 className="fp-drop-title">Drop files here</h1>
              <p className="fp-muted">or</p>
              <button className="fp-btn fp-btn-primary fp-btn-lg" onClick={() => void pickAdd()}>
                <Plus size={18} /> Add files
              </button>
              <p className="fp-muted fp-drop-note">Change, shrink, improve or zip files. Nothing leaves this PC.</p>
            </section>
            <div className="fp-tiles">
              {tiles.map((t) => (
                <div className="fp-tile fp-tile-disabled" key={t.id} aria-disabled="true">
                  <div className="fp-tile-top">
                    <span className="fp-tile-icon">
                      <t.icon size={22} />
                    </span>
                  </div>
                  <div className="fp-tile-text">
                    <span className="fp-tile-title">{t.title}</span>
                    <span className="fp-tile-desc">{t.desc}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="fp-hint">Add a file to start.</p>
          </>
        )}

        {/* S2 · Files added: hero screen */}
        {stage === "home" && entries.length > 0 && (
          <>
            <div className="fp-head">
              <h1>What do you want to do?</h1>
              <p>Pick one. New files go next to your old ones.</p>
            </div>
            <div className="fp-tiles">
              {shownTiles.map((t) => (
                <button
                  className={`fp-tile${t.id === "convert" ? " fp-tile-primary" : ""}`}
                  key={t.id}
                  onClick={() => pickTask(t.id)}
                >
                  <div className="fp-tile-top">
                    <span className="fp-tile-icon">
                      <t.icon size={22} />
                    </span>
                    <ArrowRight className="fp-tile-chevron" size={20} />
                  </div>
                  <div className="fp-tile-text">
                    <span className="fp-tile-title">{t.title}</span>
                    <span className="fp-tile-desc">{t.desc}</span>
                  </div>
                </button>
              ))}
            </div>
            <p className="fp-hint">Drop more files anywhere in this window.</p>
          </>
        )}

        {/* S3 · Task: pick a plain result */}
        {stage === "task" && task && (
          <>
            <button className="fp-back" onClick={backToTasks}>
              <ChevronLeft size={16} /> Back to tasks
            </button>
            <div className="fp-head">
              <h1>{taskHeading}</h1>
              <p>{taskSubtitle}</p>
            </div>

            {officeNeeded.length > 0 && loDep && (
              <div className="fp-notice fp-notice-warning" role="alert">
                <AlertTriangle size={18} />
                <div className="fp-notice-body">
                  <strong>
                    {officeNeeded.length === 1 ? `"${officeNeeded[0].name}" needs LibreOffice` : `${officeNeeded.length} files need LibreOffice`}
                  </strong>
                  <span>
                    FilePool uses LibreOffice to open Word, Excel and PowerPoint files. Install it, then click Check
                    again. Other files in your list still work.
                  </span>
                  <div className="fp-notice-actions">
                    <button
                      className="fp-btn fp-btn-primary fp-btn-sm"
                      onClick={() => void api.openUrl(loDep.download_url).catch((e) => setNotice(errorText(e)))}
                    >
                      <Download size={15} /> Download LibreOffice
                    </button>
                    <button className="fp-btn fp-btn-secondary fp-btn-sm" disabled={checking} onClick={() => void refreshCapabilities()}>
                      <RefreshCw size={15} /> {checking ? "Checking…" : "Check again"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {task === "convert" && targets.length > 0 && (
              <div className="fp-results" role="group" aria-label="Choose a result">
                {targets.map((t) => (
                  <button
                    key={t}
                    className={`fp-result${t === target ? " fp-result-picked" : ""}`}
                    aria-pressed={t === target}
                    onClick={() => setTarget(t)}
                  >
                    <span className="fp-result-name">{plainTargetLabel(t)}</span>
                    <span className="fp-result-ext">.{t}</span>
                  </button>
                ))}
              </div>
            )}

            {task === "convert" && skipped.length > 0 && target && (
              <div className="fp-notice fp-notice-warning">
                <AlertTriangle size={18} />
                <span>
                  {skipped.length === 1
                    ? `"${skipped[0].name}" stays as it is: it cannot become a ${plainTargetLabel(target)}.`
                    : `${skipped.length} files stay as they are: they cannot become a ${plainTargetLabel(target)}.`}{" "}
                  Pick another result, or remove them from the list.
                </span>
              </div>
            )}

            {(task === "optimize" || task === "enhance") && skipped.length > 0 && (
              <div className="fp-notice fp-notice-warning">
                <AlertTriangle size={18} />
                <span>
                  {skipped.map((s) => `"${s.name}"`).join(", ")} cannot be changed by this task and will be skipped.
                </span>
              </div>
            )}

            {task === "archive" && entries.some((e) => e.is_dir) && (
              <p className="fp-task-line">Folders are packed with everything inside them.</p>
            )}

            <div className="fp-actions">
              <button
                className="fp-btn fp-btn-primary fp-btn-lg"
                disabled={busy || supported.length === 0 || (task === "convert" && !target)}
                onClick={() => void start()}
              >
                {startLabel}
              </button>
              <button className="fp-btn fp-btn-secondary fp-btn-lg" onClick={backToTasks}>
                Back
              </button>
            </div>
          </>
        )}

        {/* S5 · Working */}
        {stage === "working" && (
          <section className="fp-panel fp-progress-panel" aria-live="polite">
            <h1 className="fp-panel-title">{task ? TASK_TITLES[task] : "Working"}</h1>
            <p className="fp-progress-text">
              {total === 1 ? "Working on your file…" : `Working on file ${currentNumber} of ${total}…`}
            </p>
            <div className="fp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <div className="fp-progress-fill" style={{ width: `${Math.max(4, progress)}%` }} />
            </div>
            <div className="fp-actions">
              <button className="fp-btn fp-btn-secondary" onClick={() => void cancelRun()}>
                Cancel
              </button>
            </div>
          </section>
        )}

        {/* S6 · Done */}
        {stage === "done" && (
          <section className="fp-panel" aria-live="polite">
            <h1 className="fp-panel-title">{doneHeading}</h1>
            <p className="fp-panel-sub">
              {failCount === 0 ? "Saved next to your old files." : "Good files are saved next to your old files."}
            </p>
            <div className="fp-done-list">
              {doneRows.map((r, i) => (
                <div className={`fp-done-row${r.ok ? "" : " fp-done-row-failed"}`} key={r.key}>
                  <span className={`fp-done-icon${r.ok ? "" : " fp-done-icon-failed"}`}>
                    {r.ok ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
                  </span>
                  <div className="fp-done-text">
                    <span className="fp-done-name">{r.name}</span>
                    {!r.ok && <span className="fp-done-reason">{r.reason}</span>}
                  </div>
                  <div className="fp-done-actions">
                    {r.ok && r.output && (
                      <>
                        <button
                          className={`fp-btn fp-btn-sm${i === 0 ? " fp-btn-primary" : " fp-btn-secondary"}`}
                          onClick={() => void api.openInExplorer(r.output!, true).catch((e) => setNotice(errorText(e)))}
                        >
                          <FolderOpen size={15} /> Show file
                        </button>
                        <button
                          className="fp-btn fp-btn-sm fp-btn-secondary"
                          onClick={() => void api.openInExplorer(r.output!, false).catch((e) => setNotice(errorText(e)))}
                        >
                          Open folder
                        </button>
                      </>
                    )}
                    {!r.ok && r.input && lastRun && (
                      <button className="fp-btn fp-btn-sm fp-btn-secondary" onClick={() => void retry(r.input)}>
                        Try again
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="fp-actions">
              <button className="fp-btn fp-btn-secondary fp-btn-lg" onClick={resetAll}>
                Do more files
              </button>
            </div>
          </section>
        )}
      </main>

      {dragOver && <div className="fp-drop-overlay">Drop files to add them</div>}

      {/* S7 · Locked file */}
      {pwOpen && (
        <div className="fp-modal-back" role="dialog" aria-modal="true" aria-labelledby="fp-pw-title">
          <div className="fp-modal">
            <h2 id="fp-pw-title">This file is locked</h2>
            <p className="fp-muted">Type the password to open the archive. FilePool never saves it.</p>
            <input
              className="fp-input"
              type="password"
              autoFocus
              autoComplete="off"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void unlock();
              }}
              aria-label="Archive password"
              placeholder="Password"
            />
            {pwError && (
              <p className="fp-error-text" role="alert">
                {pwError}
              </p>
            )}
            <div className="fp-actions">
              <button className="fp-btn fp-btn-primary" onClick={() => void unlock()}>
                Unlock
              </button>
              <button
                className="fp-btn fp-btn-ghost"
                onClick={() => {
                  setPwOpen(false);
                  setPw("");
                  setPwError("");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Theme picker: 20 themes, each with Light and Dark mode */}
      {themeOpen && settings && (
        <div
          className="fp-modal-back"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fp-theme-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setThemeOpen(false);
          }}
        >
          <div className="fp-modal fp-theme-modal">
            <div className="fp-theme-head">
              <h2 id="fp-theme-title">Theme</h2>
              <button className="fp-btn fp-btn-sm fp-btn-ghost" onClick={() => setThemeOpen(false)}>
                Close
              </button>
            </div>
            <p className="fp-muted">Pick a mode, then a theme. FilePool saves it for you.</p>
            <div className="fp-mode-toggle" role="group" aria-label="Mode">
              <button
                className={`fp-mode-btn${settings.appearance.theme_variant === "light" ? " fp-mode-picked" : ""}`}
                aria-pressed={settings.appearance.theme_variant === "light"}
                onClick={() => void saveLook(settings.appearance.theme_id, "light")}
              >
                <Sun size={15} /> Light
              </button>
              <button
                className={`fp-mode-btn${settings.appearance.theme_variant === "dark" ? " fp-mode-picked" : ""}`}
                aria-pressed={settings.appearance.theme_variant === "dark"}
                onClick={() => void saveLook(settings.appearance.theme_id, "dark")}
              >
                <Moon size={15} /> Dark
              </button>
            </div>
            <p className="fp-caption fp-theme-count">{themeChoices.length} THEMES · LIGHT AND DARK MODE</p>
            <div className="fp-theme-grid">
              {themeChoices.map((t) => {
                const p = paletteFor(t, settings.appearance.theme_variant);
                const active = t.id === settings.appearance.theme_id;
                return (
                  <button
                    key={t.id}
                    className={`fp-theme-card${active ? " fp-theme-picked" : ""}`}
                    aria-pressed={active}
                    title={t.name}
                    onClick={() => void saveLook(t.id, settings.appearance.theme_variant)}
                  >
                    <span className="fp-swatch" style={{ background: p.bg }}>
                      <span className="fp-swatch-panel" style={{ background: p.panel, borderColor: p.border }}>
                        <span className="fp-swatch-line" style={{ background: p.text }} />
                        <span className="fp-swatch-line fp-swatch-line-short" style={{ background: p.text_secondary }} />
                        <span className="fp-swatch-accent" style={{ background: p.accent }} />
                      </span>
                    </span>
                    <span className="fp-theme-name">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
