// Plain task screens: pick a result for each file, see all options, then start.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Download, RefreshCw, Settings } from "lucide-react";
import type { ArchiveExtractParams, EnhanceParams, JobRequest, OptimizeParams } from "../api/types";
import { ARCHIVE_EXTS } from "../api/types";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { makeId, mbToBytes, plainTargetLabel, supportsTarget, targetOptions } from "../utils";
import { Choice, FileRow, Notice, OutputFolderField, Tray } from "./common";
import { PasswordDialog } from "./dialogs";
import { pickFiles } from "./pickers";
import { needsLibreOffice, plural, TASK_TITLES, type TaskId } from "./model";

const TOOL_OF_TASK: Record<TaskId, "converter" | "optimizer" | "enhancer" | "archive"> = {
  convert: "converter",
  optimize: "optimizer",
  enhance: "enhancer",
  archive: "archive",
};

const TOOL_LABEL: Record<TaskId, string> = {
  convert: "Converter",
  optimize: "Optimizer",
  enhance: "Enhancer",
  archive: "Archive Manager",
};

export function TaskScreen({ task }: { task: TaskId }) {
  const entries = useApp((s) => s.topFiles);
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const removeFile = useApp((s) => s.removeFile);
  const addEntries = useApp((s) => s.addEntries);
  const moveTopToTool = useApp((s) => s.moveTopToTool);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);
  const openSettings = useApp((s) => s.openSettings);
  const runJobs = useApp((s) => s.runJobs);
  const navigate = useApp((s) => s.navigate);

  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  // Shared options
  const [outputDir, setOutputDir] = useState(settings?.file_handling.default_output_dir ?? "");
  const [overwrite, setOverwrite] = useState(settings?.file_handling.overwrite_existing ?? false);

  // Convert: one target per file
  const [rowTargets, setRowTargets] = useState<Record<string, string>>({});
  const [bulkTarget, setBulkTarget] = useState("");

  // Optimize
  const [preset, setPreset] = useState(settings?.compression.preset && settings.compression.preset !== "custom" ? settings.compression.preset : "balanced");
  const [optQuality, setOptQuality] = useState(settings?.compression.image_quality ?? 80);
  const [optScale, setOptScale] = useState("");
  const [optAudio, setOptAudio] = useState(settings?.compression.audio_bitrate_kbps ?? 128);
  const [optCrf, setOptCrf] = useState(settings?.compression.video_crf ?? 28);
  const [optPdfMeta, setOptPdfMeta] = useState(settings?.compression.pdf_remove_metadata ?? true);

  // Enhance
  const [enhMode, setEnhMode] = useState(settings?.enhancement.mode || "quality");
  const [enhScale, setEnhScale] = useState(settings?.enhancement.scale_percent ?? 200);
  const [enhFilter, setEnhFilter] = useState(settings?.enhancement.filter || "lanczos");
  const [enhQuality, setEnhQuality] = useState(settings?.enhancement.image_quality ?? 90);
  const [enhTarget, setEnhTarget] = useState(String(settings?.enhancement.target_size_mb ?? 5));

  // Archive
  const [arcFormat, setArcFormat] = useState(settings?.archive.default_format || "zip");
  const [arcName, setArcName] = useState("");
  const [arcLevel, setArcLevel] = useState(settings?.archive.compression_level ?? 6);
  const [arcPassword, setArcPassword] = useState("");
  const [arcConfirm, setArcConfirm] = useState("");
  const [extractMode, setExtractMode] = useState(settings?.archive.extract_mode === "here" ? "here" : "subfolder");

  // Locked archive password dialog
  const [pwOpen, setPwOpen] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwName, setPwName] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  const conversions = useMemo(() => capabilities?.conversions ?? {}, [capabilities]);
  const optKinds = capabilities?.optimize_kinds ?? [];
  const enhKinds = capabilities?.enhance_kinds ?? [];
  const engines = capabilities?.engines;

  const unzip = task === "archive" && entries.length > 0 && entries.every((e) => !e.is_dir && ARCHIVE_EXTS.includes(e.ext));
  const archiveTargets = useMemo(() => targetOptions(entries.filter((e) => !e.is_dir), conversions), [entries, conversions]);

  // Pick a good default target for each file and drop removed files.
  useEffect(() => {
    if (task !== "convert" || !settings) return;
    setRowTargets((prev) => {
      const next: Record<string, string> = {};
      for (const e of entries) {
        const allowed = e.is_dir ? [] : conversions[e.ext] ?? [];
        if (allowed.length === 0) continue;
        if (prev[e.path] && allowed.includes(prev[e.path])) {
          next[e.path] = prev[e.path];
          continue;
        }
        const c = settings.conversion;
        let preferred = "";
        if (e.kind === "image") preferred = c.image_format;
        else if (e.kind === "audio") preferred = c.audio_format;
        else if (e.kind === "video") preferred = c.video_format;
        else if (e.kind === "document" || e.kind === "pdf" || e.kind === "spreadsheet") preferred = c.document_format;
        next[e.path] = allowed.includes(preferred) ? preferred : allowed[0];
      }
      return next;
    });
  }, [task, entries, conversions, settings]);

  if (!settings || !capabilities) return null;

  const addFiles = async () => {
    const paths = await pickFiles("Choose files");
    if (paths.length > 0) {
      const added = await addEntries("top", paths);
      if (added === 0) setErr("No new files were added.");
    }
  };

  const clearErr = () => setErr(null);

  // ---- Convert ---------------------------------------------------------------
  const convertSkipped = entries.filter((e) => e.is_dir || (conversions[e.ext] ?? []).length === 0);
  const convertReady = entries.filter((e) => {
    const t = rowTargets[e.path] ?? "";
    return supportsTarget(e, t, conversions);
  });
  const officeNeeded =
    task === "convert" && engines && !engines.libreoffice_available
      ? entries.filter((e) => !e.is_dir && needsLibreOffice(e.kind) && (conversions[e.ext] ?? []).length === 0)
      : [];
  const loDep = engines?.dependencies.find((d) => d.id === "libreoffice");

  // ---- Optimize --------------------------------------------------------------
  const optFiles = entries.filter((e) => !e.is_dir && optKinds.includes(e.kind));
  const optSkipped = entries.filter((e) => !optFiles.includes(e));

  // ---- Enhance ---------------------------------------------------------------
  const enhFiles = entries.filter((e) => {
    if (e.is_dir) return false;
    if (enhMode === "padding") return true;
    return enhKinds.includes(e.kind);
  });
  const enhSkipped = entries.filter((e) => !enhFiles.includes(e));
  const enhTargetNumber = Number.parseFloat(enhTarget);
  const enhTargetValid = Number.isFinite(enhTargetNumber) && enhTargetNumber > 0;
  const enhTargetBytes = enhTargetValid ? mbToBytes(enhTargetNumber) : 0;

  // ---- Archive ---------------------------------------------------------------
  const arcFormats = capabilities.archive_create_formats ?? ["zip"];
  const arcFmt = arcFormats.includes(arcFormat) ? arcFormat : arcFormats[0] ?? "zip";
  const encryptable = arcFmt === "zip" || arcFmt === "7z";
  const unzipFiles = entries.filter((e) => !e.is_dir && ARCHIVE_EXTS.includes(e.ext));
  const zipPasswordMismatch = arcPassword.length > 0 && arcPassword !== arcConfirm;
  const zipPasswordUnsupported = arcPassword.length > 0 && !encryptable;

  // ---- Start -----------------------------------------------------------------
  const buildRequests = (password?: string): JobRequest[] => {
    const outDir = outputDir.trim() ? outputDir.trim() : null;
    if (task === "convert") {
      const groups = new Map<string, string[]>();
      for (const e of convertReady) {
        const t = rowTargets[e.path];
        if (!groups.has(t)) groups.set(t, []);
        groups.get(t)!.push(e.path);
      }
      return Array.from(groups.entries()).map(([target, inputs]) => ({
        id: makeId(),
        operation: { type: "convert", target },
        inputs,
        output_dir: outDir,
        overwrite,
      }));
    }
    if (task === "optimize") {
      if (optFiles.length === 0) return [];
      const params: OptimizeParams = { preset };
      if (preset === "custom") {
        params.image_quality = optQuality;
        params.audio_bitrate_kbps = optAudio;
        params.video_crf = optCrf;
        const scale = Number.parseInt(optScale, 10);
        if (Number.isFinite(scale) && scale >= 10 && scale < 100) params.image_scale_percent = scale;
      }
      params.pdf_remove_metadata = optPdfMeta;
      return [
        {
          id: makeId(),
          operation: { type: "optimize", ...params },
          inputs: optFiles.map((f) => f.path),
          output_dir: outDir,
          overwrite,
        },
      ];
    }
    if (task === "enhance") {
      if (enhFiles.length === 0) return [];
      let params: EnhanceParams;
      if (enhMode === "quality") params = { mode: "quality", scale_percent: enhScale, filter: enhFilter, image_quality: enhQuality };
      else if (enhMode === "size") params = { mode: "size", target_bytes: enhTargetBytes, image_quality: enhQuality };
      else params = { mode: "padding", target_bytes: enhTargetBytes };
      return [
        {
          id: makeId(),
          operation: { type: "enhance", ...params },
          inputs: enhFiles.map((f) => f.path),
          output_dir: outDir,
          overwrite,
        },
      ];
    }
    if (unzip) {
      const limits: ArchiveExtractParams["limits"] = {
        max_entries: settings.archive.max_entries,
        max_total_bytes: settings.archive.max_total_mb * 1024 * 1024,
        max_ratio: settings.archive.max_ratio,
        max_depth: settings.archive.max_depth,
        max_memory_kb: 512 * 1024,
      };
      return [
        {
          id: makeId(),
          operation: { type: "archive_extract", password: password || null, destination: null, subfolder: extractMode === "subfolder", limits },
          inputs: unzipFiles.map((f) => f.path),
          output_dir: outDir,
          overwrite: settings.archive.overwrite,
        },
      ];
    }
    return [
      {
        id: makeId(),
        operation: { type: "archive_create", format: arcFmt, password: arcPassword ? arcPassword : null, level: arcLevel, archive_name: arcName.trim() ? arcName.trim() : null },
        inputs: entries.map((f) => f.path),
        output_dir: outDir,
        overwrite,
      },
    ];
  };

  const startWith = async (password?: string, requestsOverride?: JobRequest[]) => {
    setErr(null);
    const requests = requestsOverride ?? buildRequests(password);
    if (requests.length === 0) return;
    setBusy(true);
    try {
      const problem = await runJobs(requests, { kind: "task", task });
      if (problem) setErr(/password|encrypt/i.test(problem) ? "This archive is locked. It needs the right password." : errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setErr(null);
    if (task === "enhance" && !enhTargetValid) {
      setErr("Type a valid size in MB first.");
      return;
    }
    if (task === "archive" && !unzip) {
      if (zipPasswordUnsupported) {
        setErr("Passwords work only with ZIP and 7Z archives. Pick one of those, or remove the password.");
        return;
      }
      if (zipPasswordMismatch) {
        setErr("The two passwords do not match.");
        return;
      }
    }
    // Locked archives ask for the password before any work starts.
    if (task === "archive" && unzip) {
      for (const f of unzipFiles) {
        try {
          await api.listArchive(f.path, null);
        } catch (e) {
          if (/password|encrypt/i.test(errorText(e))) {
            setPwName(f.name);
            setPwError("");
            setPwOpen(true);
            return;
          }
        }
      }
    }
    await startWith();
  };

  const unlock = async (password: string) => {
    if (!password) {
      setPwError("Type the password first.");
      return;
    }
    setPwBusy(true);
    try {
      for (const f of unzipFiles) {
        try {
          await api.listArchive(f.path, password);
        } catch (e) {
          if (/password|encrypt/i.test(errorText(e))) {
            setPwError("That password did not work. Try again.");
            return;
          }
        }
      }
      setPwOpen(false);
      setPwError("");
      const requests = buildRequests(password);
      await startWith(password, requests);
    } finally {
      setPwBusy(false);
    }
  };

  // ---- Labels ----------------------------------------------------------------
  const subText =
    task === "convert"
      ? "Pick a format for each file. New files go next to your old ones."
      : task === "optimize"
        ? "Pick how small the files should get. Old files stay as they are."
        : task === "enhance"
          ? "Pick what to improve. Old files stay as they are."
          : unzip
            ? "Unpack each archive into its own folder next to it."
            : "Pack your files into one archive. Old files stay as they are.";

  const totalForLabel = task === "convert" ? entries.length : task === "archive" ? (unzip ? unzipFiles.length : entries.length) : task === "optimize" ? optFiles.length : enhFiles.length;
  const readyForLabel = task === "convert" ? convertReady.length : totalForLabel;

  let startLabel = "Start";
  if (task === "convert") {
    startLabel = readyForLabel === entries.length ? `Convert ${readyForLabel} ${plural(readyForLabel, "file", "files")}` : `Convert ${readyForLabel} of ${entries.length} files`;
  } else if (task === "optimize") startLabel = `Make smaller (${optFiles.length})`;
  else if (task === "enhance") startLabel = enhMode === "padding" ? `Add padding (${enhFiles.length})` : `Improve (${enhFiles.length})`;
  else if (unzip) startLabel = `Unzip ${unzipFiles.length} ${plural(unzipFiles.length, "file", "files")}`;
  else startLabel = `Zip ${entries.length} ${plural(entries.length, "item", "items")}`;

  let startDisabled = busy || totalForLabel === 0;
  if (task === "convert") startDisabled = busy || convertReady.length === 0;
  if (task === "enhance" && !enhTargetValid) startDisabled = true;
  if (task === "archive" && !unzip && (zipPasswordMismatch || zipPasswordUnsupported)) startDisabled = true;

  const converterTool = TOOL_OF_TASK[task];

  return (
    <>
      {err && (
        <Notice kind="error" title="FilePool could not start this task" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={clearErr}>Close</button>}>
          {err}
        </Notice>
      )}

      <div className="fp-head">
        <h2 className="fp-heading">{TASK_TITLES[task]}</h2>
        <p className="fp-head-sub">{subText}</p>
      </div>

      {/* Missing LibreOffice notice, at the point of use */}
      {officeNeeded.length > 0 && loDep && (
        <Notice
          kind="warning"
          icon={<Download size={20} />}
          title="Converter needs LibreOffice"
          actions={
            <>
              <button className="fp-btn fp-btn-primary fp-btn-sm" onClick={() => void api.openUrl(loDep.download_url).catch((e) => setErr(errorText(e)))}>
                <Download size={15} /> Download LibreOffice
              </button>
              <button
                className="fp-btn fp-btn-secondary fp-btn-sm"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  await refreshCapabilities();
                  setChecking(false);
                }}
              >
                <RefreshCw size={15} /> {checking ? "Checking…" : "Check again"}
              </button>
              <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => openSettings("engine")}>
                <Settings size={15} /> See tool status in Settings
              </button>
            </>
          }
        >
          FilePool uses LibreOffice, a free office app, to change Word, Excel and PowerPoint files. Install it once, then come back. Other files still work.
        </Notice>
      )}

      {/* ---- Convert: row pickers + set-one-format-for-all strip ---- */}
      {task === "convert" && (
        <>
          {archiveTargets.length > 0 && entries.length > 1 && (
            <div className="fp-strip">
              <span className="fp-strip-ic">
                <ArrowRight size={18} />
              </span>
              <span className="fp-strip-text">Change all {entries.length} files to one format</span>
              <span className="fp-spacer" />
              <select className="fp-select fp-strip-select" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} aria-label="Format for all files">
                <option value="">Choose…</option>
                {archiveTargets.map((t) => (
                  <option key={t} value={t}>
                    {t.toUpperCase()} — {plainTargetLabel(t)}
                  </option>
                ))}
              </select>
              <button
                className="fp-btn fp-btn-secondary fp-btn-sm"
                disabled={!bulkTarget}
                onClick={() => {
                  setRowTargets((prev) => {
                    const next = { ...prev };
                    for (const e of entries) {
                      if (!e.is_dir && (conversions[e.ext] ?? []).includes(bulkTarget)) next[e.path] = bulkTarget;
                    }
                    return next;
                  });
                }}
              >
                Set for all
              </button>
            </div>
          )}

          {entries.length === 0 ? (
            <div className="fp-panel fp-empty">
              <p className="fp-empty-text">No files yet. Add files to convert.</p>
              <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void addFiles()}>
                Add files
              </button>
            </div>
          ) : (
            <div className="fp-panel fp-panel-flush">
              <div className="fp-list">
                {entries.map((e) => {
                  const allowed = e.is_dir ? [] : conversions[e.ext] ?? [];
                  return (
                    <FileRow
                      key={e.path}
                      entry={e}
                      dim={allowed.length === 0}
                      onRemove={() => removeFile("top", e.path)}
                    >
                      {allowed.length > 0 ? (
                        <select
                          className="fp-select fp-row-select"
                          value={rowTargets[e.path] ?? ""}
                          aria-label={`Format for ${e.name}`}
                          onChange={(ev) => {
                            const value = ev.target.value;
                            setRowTargets((prev) => ({ ...prev, [e.path]: value }));
                          }}
                        >
                          {allowed.map((t) => (
                            <option key={t} value={t}>
                              {plainTargetLabel(t)} (.{t})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="fp-row-note">{e.is_dir ? "Folder: skipped" : "No other format"}</span>
                      )}
                    </FileRow>
                  );
                })}
              </div>
            </div>
          )}

          {convertSkipped.length > 0 && entries.length > 0 && (
            <Notice kind="warning">
              {convertSkipped.map((s) => `"${s.name}"`).join(", ")} {convertSkipped.length === 1 ? "has" : "have"} no format FilePool can make. {convertSkipped.length === 1 ? "It stays" : "They stay"} as {convertSkipped.length === 1 ? "it is" : "they are"}.
            </Notice>
          )}
          {entries.length > convertReady.length && convertSkipped.length === 0 && entries.length > 0 && (
            <Notice kind="warning">
              {entries.length - convertReady.length} {plural(entries.length - convertReady.length, "file stays", "files stay")} as {entries.length - convertReady.length === 1 ? "it is" : "they are"}: no format is picked yet.
            </Notice>
          )}
        </>
      )}

      {/* ---- Optimize ---- */}
      {task === "optimize" && (
        <>
          <Tray entries={entries} onRemove={(p) => removeFile("top", p)} onAdd={() => void addFiles()} />
          <div className="fp-choices fp-choices-4">
            <Choice picked={preset === "max_quality"} title="Keep best quality" desc="A light touch. Files get a bit smaller." onClick={() => setPreset("max_quality")} />
            <Choice picked={preset === "balanced"} title="Balanced" desc="Good size, still looks great." onClick={() => setPreset("balanced")} />
            <Choice picked={preset === "max_compression"} title="Smallest file" desc="Smallest result. Slower to make." onClick={() => setPreset("max_compression")} />
            <Choice picked={preset === "custom"} title="My own settings" desc="Use the exact values below." onClick={() => setPreset("custom")} />
          </div>
          {optSkipped.length > 0 && entries.length > 0 && (
            <Notice kind="warning">
              {optSkipped.map((s) => `"${s.name}"`).join(", ")} cannot be made smaller by FilePool and will be skipped. Other files still run.
            </Notice>
          )}
          {optFiles.length === 0 && (
            <Notice kind="warning" title="No file fits Make smaller">
              It works for photos, PDF, audio and video. Pick another task, or add a fitting file.
            </Notice>
          )}
        </>
      )}

      {/* ---- Enhance ---- */}
      {task === "enhance" && (
        <>
          <Tray entries={entries} onRemove={(p) => removeFile("top", p)} onAdd={() => void addFiles()} />
          <div className="fp-choices fp-choices-3">
            <Choice picked={enhMode === "quality"} title="Look better" desc="Make photos and videos bigger and cleaner." onClick={() => setEnhMode("quality")} />
            <Choice picked={enhMode === "size"} title="Reach a size" desc="Add real quality until the file reaches a size." onClick={() => setEnhMode("size")} />
            <Choice picked={enhMode === "padding"} title="Add padding" desc="Add labelled bytes to reach a size. Not better quality." onClick={() => setEnhMode("padding")} />
          </div>
          {enhMode === "padding" && (
            <Notice kind="warning" title="Padding is artificial">
              It adds bytes and a clear marker line after the real file data. It does not improve quality or add playable data. Old files stay unchanged. Works with any file type.
            </Notice>
          )}
          {enhMode === "size" && (
            <Notice kind="info">
              FilePool adds real data until the file reaches the size you set. The file must already be smaller than that size. WAV, FLAC and other files need Add padding.
            </Notice>
          )}
          {enhSkipped.length > 0 && (
            <Notice kind="warning">
              {enhSkipped.map((s) => `"${s.name}"`).join(", ")} cannot be improved in this mode and will be skipped.
            </Notice>
          )}
        </>
      )}

      {/* ---- Archive ---- */}
      {task === "archive" && (
        <>
          <Tray entries={entries} onRemove={(p) => removeFile("top", p)} onAdd={() => void addFiles()} />
          {unzip && (
            <div className="fp-choices fp-choices-2">
              <Choice picked={extractMode === "subfolder"} title="Make a folder for each archive" desc="Files go into a new folder next to the archive." onClick={() => setExtractMode("subfolder")} />
              <Choice picked={extractMode === "here"} title="Unpack next to the archive" desc="Files go straight into the output folder." onClick={() => setExtractMode("here")} />
            </div>
          )}
        </>
      )}

      {/* All options: open, never collapsed */}
      {entries.length > 0 && (
        <section className="fp-panel fp-options" aria-label="All options">
          <div className="fp-options-head">
            <h3 className="fp-title">All options</h3>
            <span className="fp-help">Every control for this task. Nothing is hidden.</span>
          </div>

          {task === "optimize" && (
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Photo quality <span className="fp-hint-inline">{optQuality}</span></label>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={optQuality}
                  onChange={(e) => {
                    setOptQuality(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Lower gives smaller photos. Used with My own settings.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Shrink photos to % <span className="fp-hint-inline">optional</span></label>
                <input
                  className="fp-input"
                  type="number"
                  min={10}
                  max={99}
                  placeholder="No shrink"
                  value={optScale}
                  onChange={(e) => {
                    setOptScale(e.target.value);
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">For example 80 makes photos 80% wide. Leave empty to keep the size.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Audio quality <span className="fp-hint-inline">kbps</span></label>
                <input
                  className="fp-input"
                  type="number"
                  min={32}
                  max={320}
                  value={optAudio}
                  onChange={(e) => {
                    setOptAudio(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Lower gives smaller audio files.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Video quality <span className="fp-hint-inline">CRF {optCrf}</span></label>
                <input
                  type="range"
                  min={18}
                  max={40}
                  value={optCrf}
                  onChange={(e) => {
                    setOptCrf(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Higher gives smaller videos with less detail.</span>
              </div>
              <div className="fp-field">
                <label className="fp-check-row">
                  <input
                    type="checkbox"
                    checked={optPdfMeta}
                    onChange={(e) => {
                      setOptPdfMeta(e.target.checked);
                      setPreset("custom");
                    }}
                  />
                  <span>Remove PDF details</span>
                </label>
                <span className="fp-help">Removes author and title, and packs the file tighter.</span>
              </div>
            </div>
          )}

          {task === "enhance" && (
            <div className="fp-grid-2">
              {enhMode === "quality" && (
                <>
                  <div className="fp-field">
                    <label className="fp-label">Make photos bigger by % <span className="fp-hint-inline">100–800</span></label>
                    <input className="fp-input" type="number" min={100} max={800} value={enhScale} onChange={(e) => setEnhScale(Number(e.target.value))} />
                    <span className="fp-help">200 makes a photo twice as wide and tall. FilePool uses real resampling, not AI.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Sharpening style</label>
                    <select className="fp-select" value={enhFilter} onChange={(e) => setEnhFilter(e.target.value)}>
                      <option value="lanczos">Sharpest (Lanczos)</option>
                      <option value="bicubic">Smooth (Bicubic)</option>
                      <option value="bilinear">Soft (Bilinear)</option>
                      <option value="nearest">Blocky (Nearest)</option>
                    </select>
                    <span className="fp-help">How new pixels are filled in. Technical name: {enhFilter}.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Photo quality <span className="fp-hint-inline">{enhQuality}</span></label>
                    <input type="range" min={60} max={100} value={enhQuality} onChange={(e) => setEnhQuality(Number(e.target.value))} />
                    <span className="fp-help">Higher keeps more detail when the photo is saved again.</span>
                  </div>
                </>
              )}
              {enhMode === "size" && (
                <>
                  <div className="fp-field">
                    <label className="fp-label">Target size <span className="fp-hint-inline">MB</span></label>
                    <input className="fp-input" type="number" min={0.01} step={0.1} value={enhTarget} onChange={(e) => setEnhTarget(e.target.value)} />
                    <span className="fp-help">The file must already be smaller than this.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Photo quality <span className="fp-hint-inline">{enhQuality}</span></label>
                    <input type="range" min={60} max={100} value={enhQuality} onChange={(e) => setEnhQuality(Number(e.target.value))} />
                    <span className="fp-help">Higher uses more quality to reach the size.</span>
                  </div>
                </>
              )}
              {enhMode === "padding" && (
                <div className="fp-field">
                  <label className="fp-label">Target size <span className="fp-hint-inline">MB</span></label>
                  <input className="fp-input" type="number" min={0.01} step={0.1} value={enhTarget} onChange={(e) => setEnhTarget(e.target.value)} />
                  <span className="fp-help">Labelled bytes are added until the file reaches this size.</span>
                </div>
              )}
            </div>
          )}

          {task === "archive" && unzip && (
            <div className="fp-grid-2">
              <OutputFolderField value={outputDir} onChange={setOutputDir} label="Save in" hint="Empty = next to the archive." />
            </div>
          )}

          {task === "archive" && !unzip && (
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Format</label>
                <select className="fp-select" value={arcFmt} onChange={(e) => setArcFormat(e.target.value)}>
                  {arcFormats.map((f) => (
                    <option key={f} value={f}>
                      {f.toUpperCase()} ({plainTargetLabel(f)})
                    </option>
                  ))}
                </select>
                <span className="fp-help">ZIP and 7Z can use a password. RAR can only be opened, not made.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Archive name <span className="fp-hint-inline">optional</span></label>
                <input className="fp-input" value={arcName} onChange={(e) => setArcName(e.target.value)} placeholder="Default: name of the first file" />
              </div>
              <div className="fp-field">
                <label className="fp-label">Compression <span className="fp-hint-inline">Level {arcLevel}</span></label>
                <input type="range" min={0} max={9} value={arcLevel} onChange={(e) => setArcLevel(Number(e.target.value))} />
                <span className="fp-help">0 is fastest and largest. 9 is smallest and slowest.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Password <span className="fp-hint-inline">optional</span></label>
                <input
                  className="fp-input"
                  type="password"
                  autoComplete="new-password"
                  value={arcPassword}
                  disabled={!encryptable}
                  onChange={(e) => setArcPassword(e.target.value)}
                  placeholder={encryptable ? "Leave empty for no password" : `Not available for ${arcFmt.toUpperCase()}`}
                />
                <span className="fp-help">Goes straight to the archive tool. Never saved or logged.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Confirm password</label>
                <input
                  className="fp-input"
                  type="password"
                  autoComplete="new-password"
                  value={arcConfirm}
                  disabled={!encryptable || !arcPassword}
                  onChange={(e) => setArcConfirm(e.target.value)}
                />
                {zipPasswordMismatch && <span className="fp-error-line">The two passwords do not match.</span>}
              </div>
              <OutputFolderField value={outputDir} onChange={setOutputDir} label="Save archive in" hint="Empty = same folder as the first item." />
            </div>
          )}

          <div className="fp-options-foot">
            <OutputFolderField value={outputDir} onChange={setOutputDir} />
            {task === "archive" && unzip ? null : (
              <label className="fp-check-row fp-check-pad">
                <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
                <span>Replace a file FilePool made before</span>
                <span className="fp-help fp-help-inline">Old originals are never touched. Off = new files get a number like " (1)".</span>
              </label>
            )}
            <button className="fp-btn fp-btn-ghost fp-btn-sm fp-options-tool" onClick={() => moveTopToTool(converterTool)}>
              Open in {TOOL_LABEL[task]} <ArrowRight size={14} />
            </button>
          </div>
        </section>
      )}

      <div className="fp-bar">
        <span className="fp-bar-text">Your old files stay as they are. New files go next to them.</span>
        <span className="fp-spacer" />
        <button className="fp-btn fp-btn-secondary fp-btn-lg" onClick={() => navigate({ kind: "home" })}>
          Back
        </button>
        <button className="fp-btn fp-btn-primary fp-btn-lg" disabled={startDisabled} onClick={() => void start()}>
          {startLabel} <ArrowRight size={17} />
        </button>
      </div>

      {pwOpen && (
        <PasswordDialog
          fileName={pwName}
          error={pwError}
          busy={pwBusy}
          onSubmit={(pw) => unlock(pw)}
          onCancel={() => {
            setPwOpen(false);
            setPwError("");
          }}
        />
      )}
    </>
  );
}

