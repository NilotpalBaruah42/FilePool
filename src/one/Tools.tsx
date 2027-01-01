// Full tool screens in the same window: Converter, Optimizer, Enhancer, Archive Manager, Queue, History.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  History as HistoryIcon,
  ListChecks,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import type { ArchiveExtractParams, ArchiveInfo, EnhanceParams, JobRequest, OptimizeParams, TaskItem } from "../api/types";
import { ARCHIVE_EXTS } from "../api/types";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { formatBytes, formatDuration, formatTime, makeId, mbToBytes, mixedTargetNotice, plainTargetLabel, statusLabel, supportsTarget, targetOptions } from "../utils";
import { Choice, FileListPanel, Notice, OutputFolderField, Tray } from "./common";
import { ConfirmDialog } from "./dialogs";
import { pickFiles, pickFolder, pickFolders, pickSavePath } from "./pickers";
import { needsLibreOffice, plainOperation, plural, type ToolId } from "./model";

export function ToolScreen({ tool }: { tool: ToolId }) {
  switch (tool) {
    case "converter":
      return <ConverterTool />;
    case "optimizer":
      return <OptimizerTool />;
    case "enhancer":
      return <EnhancerTool />;
    case "archive":
      return <ArchiveTool />;
  }
}

function Wordmark({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="fp-head">
      <h2 className="fp-heading">{label}</h2>
      <p className="fp-head-sub">{hint}</p>
    </div>
  );
}

function Status({ ok, warn, children }: { ok?: boolean; warn?: boolean; children: ReactNode }) {
  return <span className={`fp-status${ok ? " fp-status-ok" : warn ? " fp-status-warn" : ""}`}>{children}</span>;
}

// ---------------------------------------------------------------------------
// A1 · Converter
// ---------------------------------------------------------------------------
function ConverterTool() {
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.toolFiles.converter);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);
  const openSettings = useApp((s) => s.openSettings);
  const runJob = useApp((s) => s.runJob);

  const [target, setTarget] = useState("");
  const [outputDir, setOutputDir] = useState(settings?.file_handling.default_output_dir ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const conversions = useMemo(() => capabilities?.conversions ?? {}, [capabilities]);
  const realFiles = files.filter((f) => !f.is_dir);
  const targets = useMemo(() => targetOptions(realFiles, conversions), [realFiles, conversions]);

  useEffect(() => {
    if (targets.length === 0) {
      if (target !== "") setTarget("");
      return;
    }
    if (targets.includes(target)) return;
    const first = realFiles[0];
    const c = settings?.conversion;
    let preferred = "";
    if (first && c) {
      if (first.kind === "image") preferred = c.image_format;
      else if (first.kind === "audio") preferred = c.audio_format;
      else if (first.kind === "video") preferred = c.video_format;
      else if (first.kind === "document" || first.kind === "pdf" || first.kind === "spreadsheet") preferred = c.document_format;
    }
    setTarget(targets.includes(preferred) ? preferred : targets[0]);
  }, [targets, target, realFiles, settings]);

  const engines = capabilities?.engines;
  const loDep = engines?.dependencies.find((d) => d.id === "libreoffice");
  const officeNeeded =
    engines && !engines.libreoffice_available ? files.filter((f) => !f.is_dir && needsLibreOffice(f.kind) && (conversions[f.ext] ?? []).length === 0) : [];
  const unsupported = files.filter((f) => !supportsTarget(f, target, conversions));
  const mixed = mixedTargetNotice(unsupported, target);
  const supportedCount = files.filter((f) => supportsTarget(f, target, conversions)).length;

  if (!settings || !capabilities) return null;

  const add = async (pickFoldersToo = false) => {
    const paths = pickFoldersToo ? await pickFolders("Choose folders") : await pickFiles("Choose files to convert");
    if (paths.length === 0) return;
    const added = await addEntries("converter", paths);
    if (added === 0) setErr("No new files were added.");
    else setErr(null);
  };

  const start = async () => {
    setErr(null);
    const supported = files.filter((f) => supportsTarget(f, target, conversions));
    if (supported.length === 0 || !target) {
      setErr("No file in the list can be converted to this format on this PC. Pick another format or add a fitting file.");
      return;
    }
    const request: JobRequest = {
      id: makeId(),
      operation: { type: "convert", target },
      inputs: supported.map((f) => f.path),
      output_dir: outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.file_handling.overwrite_existing,
    };
    setBusy(true);
    try {
      const problem = await runJob(request, { kind: "tool", tool: "converter" });
      if (problem) setErr(/libreoffice|soffice/i.test(problem) ? "This file needs LibreOffice. Install it, then try again." : errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {err && (
        <Notice kind="error" title="Converter could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setErr(null)}>Close</button>}>
          {err}
        </Notice>
      )}
      <Wordmark label="Converter" hint="Change files to another format. Only formats that work on this PC are shown." />
      <Tray entries={files} onRemove={(p) => removeFile("converter", p)} onAdd={() => void add()} addLabel="Add files" onClear={() => clearFiles("converter")} />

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

      {files.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <ArrowRight size={26} />
          </span>
          <p className="fp-empty-text">No files yet. Add files or drop them on this window.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void add()}>
            Add files
          </button>
        </div>
      ) : (
        <>
          <section className="fp-panel fp-options" aria-label="Converter options">
            <div className="fp-options-head">
              <h3 className="fp-title">What to make</h3>
              <span className="fp-help">One format for every file in the list. Files that cannot become that format are skipped.</span>
            </div>
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Convert to</label>
                <select className="fp-select" value={target} disabled={targets.length === 0} onChange={(e) => setTarget(e.target.value)}>
                  {targets.length === 0 && <option value="">No supported files yet</option>}
                  {targets.map((t) => (
                    <option key={t} value={t}>
                      {plainTargetLabel(t)} (.{t})
                    </option>
                  ))}
                </select>
                <span className="fp-help">Technical name: {(target || "—").toUpperCase()}. Lists come from the tools on this PC.</span>
              </div>
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
            </div>
            {mixed && <Notice kind="warning">{mixed}</Notice>}
            <div className="fp-bar fp-bar-flat">
              <span className="fp-bar-text">Original files are never changed. Existing files get a number like " (1)" unless Replace is on in Settings.</span>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-primary" disabled={busy || files.length === 0 || !target || supportedCount === 0} onClick={() => void start()}>
                {supportedCount === files.length ? `Convert ${files.length} ${plural(files.length, "file", "files")}` : `Convert ${supportedCount} of ${files.length} files`}{" "}
                <ArrowRight size={16} />
              </button>
            </div>
          </section>

          <FileListPanel entries={files} onRemove={(p) => removeFile("converter", p)}>
            {(e) => {
              if (e.is_dir) return <Status warn>Folder: skipped</Status>;
              if (!target) return <Status>A format is picked when you add files</Status>;
              if (supportsTarget(e, target, conversions)) return <Status ok>To {target.toUpperCase()}</Status>;
              return <Status warn>Skipped: cannot become {target.toUpperCase()}</Status>;
            }}
          </FileListPanel>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// A2 · Optimizer
// ---------------------------------------------------------------------------
function OptimizerTool() {
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.toolFiles.optimizer);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const runJob = useApp((s) => s.runJob);

  const [preset, setPreset] = useState(settings?.compression.preset && settings.compression.preset !== "custom" ? settings.compression.preset : "balanced");
  const [imageQuality, setImageQuality] = useState(settings?.compression.image_quality ?? 80);
  const [imageScale, setImageScale] = useState("");
  const [audioBitrate, setAudioBitrate] = useState(settings?.compression.audio_bitrate_kbps ?? 128);
  const [videoCrf, setVideoCrf] = useState(settings?.compression.video_crf ?? 28);
  const [pdfMeta, setPdfMeta] = useState(settings?.compression.pdf_remove_metadata ?? true);
  const [outputDir, setOutputDir] = useState(settings?.file_handling.default_output_dir ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!settings || !capabilities) return null;
  const kinds = capabilities.optimize_kinds ?? ["image", "pdf"];
  const supported = files.filter((f) => !f.is_dir && kinds.includes(f.kind));
  const skipped = files.length - supported.length;

  const add = async () => {
    const paths = await pickFiles("Choose files to make smaller");
    if (paths.length === 0) return;
    const added = await addEntries("optimizer", paths);
    if (added === 0) setErr("No new files were added.");
  };

  const start = async () => {
    setErr(null);
    if (supported.length === 0) {
      setErr("No file in the list can be made smaller by FilePool. It works for photos, PDF, audio and video.");
      return;
    }
    const params: OptimizeParams = { preset };
    if (preset === "custom") {
      params.image_quality = imageQuality;
      params.audio_bitrate_kbps = audioBitrate;
      params.video_crf = videoCrf;
      const scale = Number.parseInt(imageScale, 10);
      if (Number.isFinite(scale) && scale >= 10 && scale < 100) params.image_scale_percent = scale;
    }
    params.pdf_remove_metadata = pdfMeta;
    const request: JobRequest = {
      id: makeId(),
      operation: { type: "optimize", ...params },
      inputs: supported.map((f) => f.path),
      output_dir: outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.file_handling.overwrite_existing,
    };
    setBusy(true);
    try {
      const problem = await runJob(request, { kind: "tool", tool: "optimizer" });
      if (problem) setErr(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {err && (
        <Notice kind="error" title="Optimizer could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setErr(null)}>Close</button>}>
          {err}
        </Notice>
      )}
      <Wordmark label="Optimizer" hint="Make files smaller with exact control. Old files are never changed." />
      <Tray entries={files} onRemove={(p) => removeFile("optimizer", p)} onAdd={() => void add()} addLabel="Add files" onClear={() => clearFiles("optimizer")} />

      {files.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <CheckCircle2 size={26} />
          </span>
          <p className="fp-empty-text">No files yet. Add photos, PDF, audio or video files.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void add()}>
            Add files
          </button>
        </div>
      ) : (
        <>
          <div className="fp-choices fp-choices-4">
            <Choice picked={preset === "max_quality"} title="Keep best quality" desc="A light touch. Files get a bit smaller." onClick={() => setPreset("max_quality")} />
            <Choice picked={preset === "balanced"} title="Balanced" desc="Good size, still looks great." onClick={() => setPreset("balanced")} />
            <Choice picked={preset === "max_compression"} title="Smallest file" desc="Smallest result. Slower to make." onClick={() => setPreset("max_compression")} />
            <Choice picked={preset === "custom"} title="My own settings" desc="Use the exact values below." onClick={() => setPreset("custom")} />
          </div>

          <section className="fp-panel fp-options" aria-label="Optimizer options">
            <div className="fp-options-head">
              <h3 className="fp-title">All options</h3>
              <span className="fp-help">{preset === "custom" ? "These exact values are used." : "Change any value to switch to My own settings."}</span>
            </div>
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Photo quality <span className="fp-hint-inline">{imageQuality}</span></label>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={imageQuality}
                  onChange={(e) => {
                    setImageQuality(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Lower gives smaller photos. JPEG and WebP style quality.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Shrink photos to % <span className="fp-hint-inline">optional</span></label>
                <input
                  className="fp-input"
                  type="number"
                  min={10}
                  max={99}
                  placeholder="No shrink"
                  value={imageScale}
                  onChange={(e) => {
                    setImageScale(e.target.value);
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">80 makes photos 80% wide. Leave empty to keep the original size.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Audio quality <span className="fp-hint-inline">kbps</span></label>
                <input
                  className="fp-input"
                  type="number"
                  min={32}
                  max={320}
                  value={audioBitrate}
                  onChange={(e) => {
                    setAudioBitrate(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Lower gives smaller audio files.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Video quality <span className="fp-hint-inline">CRF {videoCrf}</span></label>
                <input
                  type="range"
                  min={18}
                  max={40}
                  value={videoCrf}
                  onChange={(e) => {
                    setVideoCrf(Number(e.target.value));
                    setPreset("custom");
                  }}
                />
                <span className="fp-help">Higher gives smaller videos with less detail.</span>
              </div>
              <div className="fp-field">
                <label className="fp-check-row">
                  <input
                    type="checkbox"
                    checked={pdfMeta}
                    onChange={(e) => {
                      setPdfMeta(e.target.checked);
                      setPreset("custom");
                    }}
                  />
                  <span>Remove PDF details</span>
                </label>
                <span className="fp-help">Removes author and title, and packs the file tighter.</span>
              </div>
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
            </div>
            {skipped > 0 && (
              <Notice kind="warning">
                {skipped} {plural(skipped, "file is", "files are")} skipped: Make smaller works for photos, PDF, audio and video. Other files still run.
              </Notice>
            )}
            <div className="fp-bar fp-bar-flat">
              <span className="fp-bar-text">If a file cannot get smaller, no new file is kept. WAV and FLAC audio are not re-encoded.</span>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-primary" disabled={busy || supported.length === 0} onClick={() => void start()}>
                Make smaller ({supported.length}) <ArrowRight size={16} />
              </button>
            </div>
          </section>

          <FileListPanel entries={files} onRemove={(p) => removeFile("optimizer", p)}>
            {(e) => (kinds.includes(e.kind) && !e.is_dir ? <Status ok>Will be made smaller</Status> : <Status warn>Skipped: not supported</Status>)}
          </FileListPanel>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// A3 · Enhancer
// ---------------------------------------------------------------------------
function EnhancerTool() {
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.toolFiles.enhancer);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const runJob = useApp((s) => s.runJob);

  const [mode, setMode] = useState(settings?.enhancement.mode || "quality");
  const [scale, setScale] = useState(settings?.enhancement.scale_percent ?? 200);
  const [filter, setFilter] = useState(settings?.enhancement.filter || "lanczos");
  const [imageQuality, setImageQuality] = useState(settings?.enhancement.image_quality ?? 90);
  const [targetMb, setTargetMb] = useState(String(settings?.enhancement.target_size_mb ?? 5));
  const [outputDir, setOutputDir] = useState(settings?.file_handling.default_output_dir ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!settings || !capabilities) return null;
  const kinds = capabilities.enhance_kinds ?? ["image"];
  const supported = files.filter((f) => {
    if (f.is_dir) return false;
    if (mode === "padding") return true;
    return kinds.includes(f.kind);
  });
  const skipped = files.length - supported.length;
  const targetNumber = Number.parseFloat(targetMb);
  const targetValid = Number.isFinite(targetNumber) && targetNumber > 0;
  const targetBytes = targetValid ? mbToBytes(targetNumber) : 0;

  const add = async () => {
    const paths = await pickFiles("Choose files to improve");
    if (paths.length === 0) return;
    const added = await addEntries("enhancer", paths);
    if (added === 0) setErr("No new files were added.");
  };

  const start = async () => {
    setErr(null);
    if (supported.length === 0) {
      setErr("No file in the list can be improved in this mode on this PC.");
      return;
    }
    if (mode !== "quality" && !targetValid) {
      setErr("Type a valid size in MB first.");
      return;
    }
    let params: EnhanceParams;
    if (mode === "quality") params = { mode: "quality", scale_percent: scale, filter, image_quality: imageQuality };
    else if (mode === "size") params = { mode: "size", target_bytes: targetBytes, image_quality: imageQuality };
    else params = { mode: "padding", target_bytes: targetBytes };
    const request: JobRequest = {
      id: makeId(),
      operation: { type: "enhance", ...params },
      inputs: supported.map((f) => f.path),
      output_dir: outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.file_handling.overwrite_existing,
    };
    setBusy(true);
    try {
      const problem = await runJob(request, { kind: "tool", tool: "enhancer" });
      if (problem) setErr(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {err && (
        <Notice kind="error" title="Enhancer could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setErr(null)}>Close</button>}>
          {err}
        </Notice>
      )}
      <Wordmark label="Enhancer" hint="Improve photos and videos, reach a size, or add padding. Old files are never changed." />
      <Tray entries={files} onRemove={(p) => removeFile("enhancer", p)} onAdd={() => void add()} addLabel="Add files" onClear={() => clearFiles("enhancer")} />

      {files.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <RefreshCw size={26} />
          </span>
          <p className="fp-empty-text">No files yet. Add photos, audio or video files.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void add()}>
            Add files
          </button>
        </div>
      ) : (
        <>
          <div className="fp-choices fp-choices-3">
            <Choice picked={mode === "quality"} title="Look better" desc="Make photos and videos bigger and cleaner." onClick={() => setMode("quality")} />
            <Choice picked={mode === "size"} title="Reach a size" desc="Add real quality until the file reaches a size." onClick={() => setMode("size")} />
            <Choice picked={mode === "padding"} title="Add padding" desc="Add labelled bytes to reach a size. Not better quality." onClick={() => setMode("padding")} />
          </div>

          <section className="fp-panel fp-options" aria-label="Enhancer options">
            <div className="fp-options-head">
              <h3 className="fp-title">All options</h3>
              <span className="fp-help">Settings for the chosen way to improve.</span>
            </div>
            <div className="fp-grid-2">
              {mode === "quality" && (
                <>
                  <div className="fp-field">
                    <label className="fp-label">Make photos bigger by % <span className="fp-hint-inline">100–800</span></label>
                    <input className="fp-input" type="number" min={100} max={800} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
                    <span className="fp-help">200 makes a photo twice as wide and tall. Real resampling, no AI.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Sharpening style</label>
                    <select className="fp-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
                      <option value="lanczos">Sharpest (Lanczos)</option>
                      <option value="bicubic">Smooth (Bicubic)</option>
                      <option value="bilinear">Soft (Bilinear)</option>
                      <option value="nearest">Blocky (Nearest)</option>
                    </select>
                    <span className="fp-help">How new pixels are filled in. Technical name: {filter}.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Photo quality <span className="fp-hint-inline">{imageQuality}</span></label>
                    <input type="range" min={60} max={100} value={imageQuality} onChange={(e) => setImageQuality(Number(e.target.value))} />
                    <span className="fp-help">Higher keeps more detail. Audio and video use the defaults from Settings.</span>
                  </div>
                </>
              )}
              {mode === "size" && (
                <>
                  <div className="fp-field">
                    <label className="fp-label">Target size <span className="fp-hint-inline">MB</span></label>
                    <input className="fp-input" type="number" min={0.01} step={0.1} value={targetMb} onChange={(e) => setTargetMb(e.target.value)} />
                    {!targetValid && <span className="fp-error-line">Type a size in MB, for example 5.</span>}
                    <span className="fp-help">The file must already be smaller than this.</span>
                  </div>
                  <div className="fp-field">
                    <label className="fp-label">Photo quality <span className="fp-hint-inline">{imageQuality}</span></label>
                    <input type="range" min={60} max={100} value={imageQuality} onChange={(e) => setImageQuality(Number(e.target.value))} />
                    <span className="fp-help">Higher uses more quality to reach the size.</span>
                  </div>
                </>
              )}
              {mode === "padding" && (
                <div className="fp-field">
                  <label className="fp-label">Target size <span className="fp-hint-inline">MB</span></label>
                  <input className="fp-input" type="number" min={0.01} step={0.1} value={targetMb} onChange={(e) => setTargetMb(e.target.value)} />
                  {!targetValid && <span className="fp-error-line">Type a size in MB, for example 5.</span>}
                  <span className="fp-help">Labelled bytes are added until the file reaches this size.</span>
                </div>
              )}
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
            </div>

            {mode === "padding" && (
              <Notice kind="warning" title="Padding is artificial">
                It adds bytes and a clear marker line after the real file data. It does not improve quality or add playable data. Old files stay unchanged. Works with any file type.
              </Notice>
            )}
            {mode === "size" && (
              <Notice kind="info">
                Size target adds real data: more quality and more pixels for photos, a higher bitrate for audio and video. Aim for{" "}
                {targetValid ? `${targetNumber.toFixed(2)} MB` : "the target"}. WAV, FLAC and other files need Add padding.
              </Notice>
            )}
            {skipped > 0 && mode !== "padding" && (
              <Notice kind="warning">
                {skipped} {plural(skipped, "file is", "files are")} skipped in this mode. Use Add padding for other file types.
              </Notice>
            )}
            <div className="fp-bar fp-bar-flat">
              <span className="fp-bar-text">This does not invent detail. It never claims to restore lost parts of a photo.</span>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-primary" disabled={busy || supported.length === 0 || (mode !== "quality" && !targetValid)} onClick={() => void start()}>
                {mode === "padding" ? "Add padding" : mode === "size" ? "Reach the size" : "Improve"} ({supported.length}) <ArrowRight size={16} />
              </button>
            </div>
          </section>

          <FileListPanel entries={files} onRemove={(p) => removeFile("enhancer", p)}>
            {(e) => (mode === "padding" || kinds.includes(e.kind) ? <Status ok>Will be improved</Status> : <Status warn>Skipped: use Add padding</Status>)}
          </FileListPanel>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// A4 · Archive Manager
// ---------------------------------------------------------------------------
function ArchiveTool() {
  const view = useApp((s) => s.archiveView);
  const setView = useApp((s) => s.setArchiveView);
  const tabs: { id: "create" | "extract" | "browse"; label: string; icon: typeof FilePlus2 }[] = [
    { id: "create", label: "Create", icon: FilePlus2 },
    { id: "extract", label: "Extract", icon: FolderOpen },
    { id: "browse", label: "Browse and test", icon: Search },
  ];
  const help =
    view === "create"
      ? "Pack files and folders into one archive."
      : view === "extract"
        ? "Unpack archives into a folder. Passwords are never saved."
        : "Look inside an archive, test it, or unpack it to a folder.";
  return (
    <>
      <Wordmark label="Archive Manager" hint={help} />
      <div className="fp-tabs" role="tablist" aria-label="Archive jobs">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={view === t.id} className={`fp-tab${view === t.id ? " fp-tab-picked" : ""}`} onClick={() => setView(t.id)}>
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>
      {view === "create" && <ArchiveCreate />}
      {view === "extract" && <ArchiveExtract />}
      {view === "browse" && <ArchiveBrowse />}
    </>
  );
}

function ArchiveCreate() {
  const settings = useApp((s) => s.settings);
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.toolFiles.archive);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const runJob = useApp((s) => s.runJob);

  const [format, setFormat] = useState(settings?.archive.default_format || "zip");
  const [password, setPassword] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [level, setLevel] = useState(settings?.archive.compression_level ?? 6);
  const [name, setName] = useState("");
  const [outputDir, setOutputDir] = useState(settings?.file_handling.default_output_dir ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!settings || !capabilities) return null;
  const formats = capabilities.archive_create_formats ?? ["zip"];
  const fmt = formats.includes(format) ? format : formats[0] ?? "zip";
  const encryptable = fmt === "zip" || fmt === "7z";
  const mismatch = password.length > 0 && password !== confirmPw;
  const unsupported = password.length > 0 && !encryptable;

  const addFiles = async (folders: boolean) => {
    const paths = folders ? await pickFolders("Choose folders to pack") : await pickFiles("Choose files to pack");
    if (paths.length === 0) return;
    const added = await addEntries("archive", paths);
    if (added === 0) setErr("No new files were added.");
  };

  const start = async () => {
    setErr(null);
    if (files.length === 0) {
      setErr("Add files or folders first.");
      return;
    }
    if (unsupported) {
      setErr(`Passwords work only with ZIP and 7Z. Pick one of those, or remove the password for ${fmt.toUpperCase()}.`);
      return;
    }
    if (mismatch) {
      setErr("The two passwords do not match.");
      return;
    }
    const request: JobRequest = {
      id: makeId(),
      operation: {
        type: "archive_create",
        format: fmt,
        password: password ? password : null,
        level,
        archive_name: name.trim() ? name.trim() : null,
      },
      inputs: files.map((f) => f.path),
      output_dir: outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.file_handling.overwrite_existing,
    };
    setBusy(true);
    try {
      const problem = await runJob(request, { kind: "tool", tool: "archive" });
      if (problem) setErr(errorText(problem));
      else {
        setPassword("");
        setConfirmPw("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {err && (
        <Notice kind="error" title="Archive Manager could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setErr(null)}>Close</button>}>
          {err}
        </Notice>
      )}
      <Tray
        entries={files}
        onRemove={(p) => removeFile("archive", p)}
        onAdd={() => void addFiles(false)}
        addLabel="Add files"
        onClear={() => clearFiles("archive")}
        extraActions={
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void addFiles(true)}>
            <FolderPlus size={15} /> Add folder
          </button>
        }
      />
      {files.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <FilePlus2 size={26} />
          </span>
          <p className="fp-empty-text">No files or folders yet. Folders are packed with everything inside them.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void addFiles(false)}>
            Add files
          </button>
        </div>
      ) : (
        <>
          <section className="fp-panel fp-options" aria-label="Create archive options">
            <div className="fp-options-head">
              <h3 className="fp-title">All options</h3>
              <span className="fp-help">Folders are packed with their contents. Symbolic links are not followed.</span>
            </div>
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Format</label>
                <select className="fp-select" value={fmt} onChange={(e) => setFormat(e.target.value)}>
                  {formats.map((f) => (
                    <option key={f} value={f}>
                      {plainTargetLabel(f)} (.{f})
                    </option>
                  ))}
                </select>
                <span className="fp-help">ZIP and 7Z can use a password. RAR can only be opened, not made.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Archive name <span className="fp-hint-inline">optional</span></label>
                <input className="fp-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Default: name of the first item" />
              </div>
              <div className="fp-field">
                <label className="fp-label">Compression <span className="fp-hint-inline">Level {level}</span></label>
                <input type="range" min={0} max={9} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
                <span className="fp-help">0 is fastest and largest. 9 is smallest and slowest.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Password <span className="fp-hint-inline">optional</span></label>
                <input
                  className="fp-input"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  disabled={!encryptable}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={encryptable ? "Leave empty for no password" : `Not available for ${fmt.toUpperCase()}`}
                />
                <span className="fp-help">Goes straight to the archive tool. Never saved or logged.</span>
              </div>
              <div className="fp-field">
                <label className="fp-label">Confirm password</label>
                <input className="fp-input" type="password" autoComplete="new-password" value={confirmPw} disabled={!encryptable || !password} onChange={(e) => setConfirmPw(e.target.value)} />
                {mismatch && <span className="fp-error-line">The two passwords do not match.</span>}
              </div>
              <OutputFolderField value={outputDir} onChange={setOutputDir} label="Save archive in" hint="Empty = same folder as the first item." />
            </div>
            <div className="fp-bar fp-bar-flat">
              <span className="fp-bar-text">{files.length} {plural(files.length, "item", "items")} in the list. Old files stay as they are.</span>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-primary" disabled={busy || files.length === 0 || mismatch || unsupported} onClick={() => void start()}>
                Create .{fmt} archive ({files.length}) <ArrowRight size={16} />
              </button>
            </div>
          </section>
          <FileListPanel entries={files} onRemove={(p) => removeFile("archive", p)}>
            {(e) => <Status>{e.is_dir ? "Folder: packed with its contents" : "Will be packed"}</Status>}
          </FileListPanel>
        </>
      )}
    </>
  );
}

function ArchiveExtract() {
  const settings = useApp((s) => s.settings);
  const files = useApp((s) => s.toolFiles.archive);
  const addEntries = useApp((s) => s.addEntries);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const runJob = useApp((s) => s.runJob);

  const [password, setPassword] = useState("");
  const [mode, setMode] = useState(settings?.archive.extract_mode === "here" ? "here" : "subfolder");
  const [destMode, setDestMode] = useState<"default" | "custom">("default");
  const [customDest, setCustomDest] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!settings) return null;
  const archives = files.filter((f) => !f.is_dir && ARCHIVE_EXTS.includes(f.ext));
  const skipped = files.length - archives.length;

  const add = async () => {
    const paths = await pickFiles("Choose archives to extract");
    if (paths.length === 0) return;
    const added = await addEntries("archive", paths);
    if (added === 0) setErr("No new files were added.");
  };

  const start = async () => {
    setErr(null);
    if (archives.length === 0) {
      setErr("Add at least one archive (ZIP, 7Z, RAR, TAR, GZ, BZ2 or XZ).");
      return;
    }
    if (destMode === "custom" && !customDest.trim()) {
      setErr("Choose a destination folder, or use the output folder below.");
      return;
    }
    const limits: ArchiveExtractParams["limits"] = {
      max_entries: settings.archive.max_entries,
      max_total_bytes: settings.archive.max_total_mb * 1024 * 1024,
      max_ratio: settings.archive.max_ratio,
      max_depth: settings.archive.max_depth,
      max_memory_kb: 512 * 1024,
    };
    const request: JobRequest = {
      id: makeId(),
      operation: {
        type: "archive_extract",
        password: password ? password : null,
        destination: destMode === "custom" && customDest.trim() ? customDest.trim() : null,
        subfolder: mode === "subfolder",
        limits,
      },
      inputs: archives.map((f) => f.path),
      output_dir: destMode === "default" && outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.archive.overwrite,
    };
    setBusy(true);
    try {
      const problem = await runJob(request, { kind: "tool", tool: "archive" });
      if (problem) setErr(/password|encrypt/i.test(problem) ? "The archive is locked. Type the right password and try again." : errorText(problem));
      else setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {err && (
        <Notice kind="error" title="Archive Manager could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setErr(null)}>Close</button>}>
          {err}
        </Notice>
      )}
      <Tray entries={files} onRemove={(p) => removeFile("archive", p)} onAdd={() => void add()} addLabel="Add archives" onClear={() => clearFiles("archive")} />
      {files.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <FolderOpen size={26} />
          </span>
          <p className="fp-empty-text">No archives yet. Add an archive or drop one on this window.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void add()}>
            Add archives
          </button>
        </div>
      ) : (
        <>
          <div className="fp-choices fp-choices-2">
            <Choice picked={mode === "subfolder"} title="New folder for each archive" desc="Files go into a folder next to the archive." onClick={() => setMode("subfolder")} />
            <Choice picked={mode === "here"} title="Directly in the output folder" desc="Files go straight into the folder below." onClick={() => setMode("here")} />
          </div>
          <section className="fp-panel fp-options" aria-label="Extract archive options">
            <div className="fp-options-head">
              <h3 className="fp-title">All options</h3>
              <span className="fp-help">A folder gets " (1)" if it already has files. Nothing is replaced unless Overwrite is on in Settings.</span>
            </div>
            <div className="fp-grid-2">
              <div className="fp-field">
                <label className="fp-label">Save files where</label>
                <select className="fp-select" value={destMode} onChange={(e) => setDestMode(e.target.value as "default" | "custom")}>
                  <option value="default">Use the output folder below</option>
                  <option value="custom">A fixed folder I choose…</option>
                </select>
                {destMode === "custom" && (
                  <div className="fp-inline">
                    <input className="fp-input fp-grow" value={customDest} onChange={(e) => setCustomDest(e.target.value)} placeholder="Destination folder" />
                    <button
                      className="fp-btn fp-btn-secondary fp-btn-sm"
                      onClick={async () => {
                        const dir = await pickFolder("Choose destination folder");
                        if (dir) setCustomDest(dir);
                      }}
                    >
                      Browse
                    </button>
                  </div>
                )}
              </div>
              <div className="fp-field">
                <label className="fp-label">Password <span className="fp-hint-inline">only if locked</span></label>
                <input className="fp-input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave empty if not locked" />
                <span className="fp-help">Never stored or logged. A wrong password gives a plain error, never a fake result.</span>
              </div>
              {destMode === "default" && <OutputFolderField value={outputDir} onChange={setOutputDir} label="Output folder" hint="Empty = next to the archive." />}
            </div>
            {skipped > 0 && (
              <Notice kind="warning">
                {skipped} {plural(skipped, "item is", "items are")} not an archive and will be skipped.
              </Notice>
            )}
            <div className="fp-bar fp-bar-flat">
              <span className="fp-bar-text">
                Limits: up to {settings.archive.max_entries} entries, {settings.archive.max_total_mb} MB total, depth {settings.archive.max_depth}. Unsafe paths are blocked.
              </span>
              <span className="fp-spacer" />
              <button className="fp-btn fp-btn-primary" disabled={busy || archives.length === 0} onClick={() => void start()}>
                Extract {archives.length} {plural(archives.length, "archive", "archives")} <ArrowRight size={16} />
              </button>
            </div>
          </section>
          <FileListPanel entries={files} onRemove={(p) => removeFile("archive", p)}>
            {(e) => (!e.is_dir && ARCHIVE_EXTS.includes(e.ext) ? <Status ok>Archive</Status> : <Status warn>Not an archive: skipped</Status>)}
          </FileListPanel>
        </>
      )}
    </>
  );
}

function ArchiveBrowse() {
  const settings = useApp((s) => s.settings);
  const runJob = useApp((s) => s.runJob);
  const [path, setPath] = useState("");
  const [password, setPassword] = useState("");
  const [info, setInfo] = useState<ArchiveInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const listNow = async (archivePath = path, pw = password) => {
    if (!archivePath.trim()) {
      setError("Choose an archive file first.");
      return;
    }
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      setInfo(await api.listArchive(archivePath.trim(), pw ? pw : null));
    } catch (e) {
      const text = errorText(e);
      setError(/password|encrypt/i.test(text) ? "This archive is locked. Type its password, then list it again." : text);
    } finally {
      setLoading(false);
    }
  };

  const limits = settings
    ? {
        max_entries: settings.archive.max_entries,
        max_total_bytes: settings.archive.max_total_mb * 1024 * 1024,
        max_ratio: settings.archive.max_ratio,
        max_depth: settings.archive.max_depth,
        max_memory_kb: 512 * 1024,
      }
    : undefined;

  const testArchive = async () => {
    if (!info || !settings) return;
    setActionError(null);
    const problem = await runJob(
      { id: makeId(), operation: { type: "archive_test", password: password ? password : null }, inputs: [info.path], output_dir: null, overwrite: false },
      { kind: "tool", tool: "archive" },
    );
    if (problem) setActionError(errorText(problem));
  };

  const extractTo = async () => {
    if (!info || !settings || !limits) return;
    setActionError(null);
    const dest = await pickFolder("Choose a folder for extraction");
    if (!dest) return;
    const problem = await runJob(
      {
        id: makeId(),
        operation: { type: "archive_extract", password: password ? password : null, destination: dest, subfolder: false, limits },
        inputs: [info.path],
        output_dir: null,
        overwrite: settings.archive.overwrite,
      },
      { kind: "tool", tool: "archive" },
    );
    if (problem) setActionError(errorText(problem));
  };

  const shown = info ? info.entries.slice(0, 300) : [];

  return (
    <>
      {actionError && (
        <Notice kind="error" title="Archive Manager could not start" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setActionError(null)}>Close</button>}>
          {actionError}
        </Notice>
      )}
      <section className="fp-panel fp-options" aria-label="Browse archive options">
        <div className="fp-options-head">
          <h3 className="fp-title">Look inside an archive</h3>
          <span className="fp-help">Listing only reads the list of files. Nothing is unpacked until you ask.</span>
        </div>
        <div className="fp-grid-2">
          <div className="fp-field">
            <label className="fp-label">Archive file</label>
            <div className="fp-inline">
              <input className="fp-input fp-grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Choose an archive file" />
              <button
                className="fp-btn fp-btn-secondary fp-btn-sm"
                onClick={async () => {
                  const picked = await pickFiles("Choose an archive");
                  if (picked[0]) {
                    setPath(picked[0]);
                    setInfo(null);
                    await listNow(picked[0]);
                  }
                }}
              >
                <FolderOpen size={15} /> Choose…
              </button>
            </div>
          </div>
          <div className="fp-field">
            <label className="fp-label">Password <span className="fp-hint-inline">if locked</span></label>
            <div className="fp-inline">
              <input className="fp-input fp-grow" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave empty if not locked" />
              <button className="fp-btn fp-btn-primary fp-btn-sm" disabled={loading} onClick={() => void listNow()}>
                {loading ? "Reading…" : "List contents"}
              </button>
            </div>
            <span className="fp-help">Never stored or logged.</span>
          </div>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
      </section>

      {info && (
        <section className="fp-panel" aria-label="Archive contents">
          <div className="fp-info-row">
            <span className="fp-chip-static">.{info.format}</span>
            <span className="fp-chip-static">{info.entry_count} entries</span>
            <span className="fp-chip-static">{formatBytes(info.total_size)} unpacked</span>
            {info.total_compressed > 0 && <span className="fp-chip-static">{formatBytes(info.total_compressed)} packed</span>}
            {info.encrypted && <Status warn>Locked with a password</Status>}
            {info.truncated && <Status warn>List shortened to 20,000 entries</Status>}
            <span className="fp-spacer" />
            <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void testArchive()}>
              <ShieldCheck size={15} /> Test archive
            </button>
            <button className="fp-btn fp-btn-primary fp-btn-sm" onClick={() => void extractTo()}>
              <FolderOpen size={15} /> Extract to folder…
            </button>
          </div>
          <div className="fp-table-scroll">
            <table className="fp-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="fp-num">Size</th>
                  <th className="fp-num">Packed</th>
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e, i) => (
                  <tr key={`${e.name}-${i}`}>
                    <td>
                      <span className="fp-cell-name" title={e.name}>
                        {e.name}
                      </span>
                    </td>
                    <td className="fp-num">{e.is_dir ? "—" : formatBytes(e.size)}</td>
                    <td className="fp-num">{e.compressed_size > 0 ? formatBytes(e.compressed_size) : "—"}</td>
                    <td>{e.encrypted ? "Locked" : e.is_dir ? "Folder" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {info.entries.length > shown.length && (
            <p className="fp-help">
              Showing the first {shown.length} of {info.entry_count} entries.
            </p>
          )}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// A5 · Queue
// ---------------------------------------------------------------------------
export function QueueScreen() {
  const queue = useApp((s) => s.queue);
  const refreshQueue = useApp((s) => s.refreshQueue);
  const navigate = useApp((s) => s.navigate);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; text: string; label: string; run: () => Promise<unknown> } | null>(null);

  const counts = {
    queued: queue.filter((t) => t.status === "queued").length,
    running: queue.filter((t) => t.status === "running").length,
    done: queue.filter((t) => t.status === "done").length,
    failed: queue.filter((t) => t.status === "failed").length,
    cancelled: queue.filter((t) => t.status === "cancelled").length,
  };
  const active = counts.queued + counts.running;
  const finished = counts.done + counts.failed + counts.cancelled;

  const run = async (fn: () => Promise<unknown>) => {
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(`FilePool could not do that: ${errorText(e)}`);
    }
    await refreshQueue();
  };

  const togglePause = async () => {
    await run(async () => {
      if (paused) await api.resumeQueue();
      else await api.pauseQueue();
    });
    setPaused((p) => !p);
  };

  return (
    <>
      {msg && (
        <Notice kind="error" actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setMsg(null)}>Close</button>}>
          {msg}
        </Notice>
      )}
      <Wordmark label="Queue" hint="Watch and control work. Pause new tasks, stop one, or try a failed one again." />

      <div className="fp-stats">
        <div className="fp-stat">
          <span className="fp-stat-value">{active}</span>
          <span className="fp-stat-label">Waiting or working</span>
        </div>
        <div className="fp-stat">
          <span className="fp-stat-value">{counts.done}</span>
          <span className="fp-stat-label">Done</span>
        </div>
        <div className="fp-stat">
          <span className="fp-stat-value">{counts.failed}</span>
          <span className="fp-stat-label">Failed</span>
        </div>
        <div className="fp-stat">
          <span className="fp-stat-value">{counts.cancelled}</span>
          <span className="fp-stat-label">Cancelled</span>
        </div>
      </div>

      <div className="fp-toolbar">
        <button className="fp-btn fp-btn-secondary fp-btn-sm" disabled={active === 0 && !paused} onClick={() => void togglePause()}>
          {paused ? <Play size={15} /> : <Pause size={15} />} {paused ? "Resume" : "Pause new tasks"}
        </button>
        <button
          className="fp-btn fp-btn-secondary fp-btn-sm"
          disabled={active === 0}
          onClick={() =>
            setConfirm({
              title: "Stop all waiting and working tasks?",
              text: "Tasks that already finished keep their files. This cannot be undone.",
              label: "Stop all",
              run: () => api.cancelAllTasks(),
            })
          }
        >
          <Ban size={15} /> Cancel all
        </button>
        <button
          className="fp-btn fp-btn-ghost fp-btn-sm"
          disabled={finished === 0}
          onClick={() =>
            setConfirm({
              title: "Clear finished tasks from the list?",
              text: "This only clears the list in Queue. History and your files stay as they are.",
              label: "Clear list",
              run: () => api.clearFinishedTasks(),
            })
          }
        >
          <Trash2 size={15} /> Clear finished
        </button>
        <span className="fp-spacer" />
        <span className="fp-help">
          {paused ? "New tasks wait until you press Resume." : "Tasks start on their own. The number at once comes from Settings."}
        </span>
      </div>

      {queue.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <ListChecks size={26} />
          </span>
          <p className="fp-empty-text">Nothing in the queue. Start a task on the main page or in a tool.</p>
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => navigate({ kind: "home" })}>
            Go to the main page
          </button>
        </div>
      ) : (
        <div className="fp-panel fp-panel-flush">
          <div className="fp-list">
            {queue.map((t) => (
              <QueueRow
                key={t.id}
                task={t}
                onRun={run}
                onConfirm={(c) => setConfirm(c)}
                onMsg={setMsg}
              />
            ))}
          </div>
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          text={confirm.text}
          confirmLabel={confirm.label}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const fn = confirm.run;
            setConfirm(null);
            await run(fn);
          }}
        />
      )}
    </>
  );
}

function QueueRow({
  task,
  onRun,
  onConfirm,
  onMsg,
}: {
  task: TaskItem;
  onRun: (fn: () => Promise<unknown>) => Promise<void>;
  onConfirm: (c: { title: string; text: string; label: string; run: () => Promise<unknown> }) => void;
  onMsg: (s: string) => void;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, task.progress)) * 100);
  const isActive = task.status === "queued" || task.status === "running";
  const icon =
    task.status === "done" ? (
      <CheckCircle2 size={19} />
    ) : task.status === "failed" ? (
      <XCircle size={19} />
    ) : task.status === "cancelled" ? (
      <Ban size={18} />
    ) : task.status === "running" ? (
      <ArrowRight size={18} />
    ) : (
      <Clock size={18} />
    );
  const tone = task.status === "done" ? "ok" : task.status === "failed" ? "err" : task.status === "running" ? "run" : "";
  const line =
    task.status === "failed"
      ? task.error ?? task.message ?? "Failed"
      : task.status === "done"
        ? task.result_message ?? task.message
        : task.status === "queued"
          ? "Waiting to start"
          : task.status === "cancelled"
            ? "Cancelled"
            : `${pct}% · ${task.message || "Working…"}`;

  return (
    <div className="fp-qrow">
      <span className={`fp-job-ic fp-job-ic-${tone}`}>{icon}</span>
      <div className="fp-qrow-main">
        <div className="fp-qrow-top">
          <span className="fp-qrow-name" title={task.inputs.join("\n")}>
            {task.title}
          </span>
          <span className={`fp-status${task.status === "done" ? " fp-status-ok" : task.status === "failed" ? " fp-status-err" : task.status === "running" ? " fp-status-run" : ""}`}>
            {statusLabel(task.status)}
          </span>
        </div>
        <span className="fp-row-meta">
          {plainOperation(task.operation_label)} · Added {formatTime(task.created_at)}
          {task.attempts > 1 ? ` · try ${task.attempts}` : ""}
          {task.bytes_in > 0 ? ` · ${formatBytes(task.bytes_in)}${task.status === "done" && task.bytes_out > 0 ? ` → ${formatBytes(task.bytes_out)}` : ""}` : ""}
        </span>
        {task.status === "running" && (
          <div className="fp-progress fp-progress-sm">
            <div className="fp-progress-fill" style={{ width: `${Math.max(3, pct)}%` }} />
          </div>
        )}
        {line && <span className={`fp-qrow-line${task.status === "failed" ? " fp-qrow-line-err" : ""}`}>{line}</span>}
      </div>
      <div className="fp-qrow-actions">
        {isActive && (
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void onRun(() => api.cancelTask(task.id))}>
            Cancel
          </button>
        )}
        {task.can_retry && (task.status === "failed" || task.status === "cancelled") && (
          <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void onRun(() => api.retryTask(task.id))}>
            <RotateCcw size={14} /> Try again
          </button>
        )}
        {task.status === "done" && task.outputs.length > 0 && (
          <button
            className="fp-btn fp-btn-secondary fp-btn-sm"
            onClick={() => void api.openInExplorer(task.outputs[0], task.kind !== "archive_extract").catch((e) => onMsg(errorText(e)))}
          >
            <FolderOpen size={14} /> {task.kind === "archive_extract" ? "Open folder" : "Show file"}
          </button>
        )}
        {!isActive && (
          <button
            className="fp-btn fp-btn-ghost fp-btn-sm"
            onClick={() =>
              onConfirm({
                title: "Remove this task from Queue?",
                text: `${task.title} leaves the Queue list. History and your files stay as they are.`,
                label: "Remove",
                run: () => api.removeTask(task.id),
              })
            }
          >
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A6 · History
// ---------------------------------------------------------------------------
export function HistoryScreen() {
  const history = useApp((s) => s.history);
  const refreshHistory = useApp((s) => s.refreshHistory);
  const navigate = useApp((s) => s.navigate);
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((h) => {
      if (status !== "all" && h.status !== status) return false;
      if (!q) return true;
      return (
        h.title.toLowerCase().includes(q) ||
        h.label.toLowerCase().includes(q) ||
        h.inputs.some((i) => i.toLowerCase().includes(q)) ||
        h.outputs.some((o) => o.toLowerCase().includes(q))
      );
    });
  }, [history, status, query]);

  const exportCsv = async () => {
    setMsg(null);
    try {
      const path = await pickSavePath("Export history as CSV", "filepool-history.csv", ["csv"], "CSV");
      if (!path) return;
      await api.exportHistory(path);
      setMsg({ kind: "success", text: "History exported." });
    } catch (e) {
      setMsg({ kind: "error", text: `History was not exported: ${errorText(e)}` });
    }
  };

  const removeEntry = async (id: string) => {
    setMsg(null);
    try {
      await api.removeHistory(id);
      await refreshHistory();
    } catch (e) {
      setMsg({ kind: "error", text: errorText(e) });
    }
  };

  return (
    <>
      {msg && (
        <Notice kind={msg.kind} actions={<button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => setMsg(null)}>Close</button>}>
          {msg.text}
        </Notice>
      )}
      <Wordmark label="History" hint="Every finished task stays on this PC. Passwords are never shown." />

      <section className="fp-panel fp-options" aria-label="History controls">
        <div className="fp-inline fp-wrap">
          <div className="fp-field fp-grow">
            <label className="fp-label">Search</label>
            <input className="fp-input" placeholder="File name, task or folder" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="fp-field">
            <label className="fp-label">Show</label>
            <select className="fp-select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All results</option>
              <option value="done">Done</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="fp-field">
            <label className="fp-label">&nbsp;</label>
            <div className="fp-inline">
              <button className="fp-btn fp-btn-secondary fp-btn-sm" disabled={history.length === 0} onClick={() => void exportCsv()}>
                <Download size={15} /> Export CSV
              </button>
              <button className="fp-btn fp-btn-danger fp-btn-sm" disabled={history.length === 0} onClick={() => setConfirmClear(true)}>
                <Trash2 size={15} /> Clear history
              </button>
            </div>
          </div>
        </div>
        <span className="fp-help">
          Showing {filtered.length} of {history.length} entries.
        </span>
      </section>

      {filtered.length === 0 ? (
        <div className="fp-panel fp-empty">
          <span className="fp-empty-ic">
            <HistoryIcon size={26} />
          </span>
          <p className="fp-empty-text">{history.length === 0 ? "No finished tasks yet. Start a task and it shows up here." : "No entries match the search or filter."}</p>
          {history.length === 0 ? (
            <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => navigate({ kind: "home" })}>
              Go to the main page
            </button>
          ) : (
            <button
              className="fp-btn fp-btn-secondary fp-btn-sm"
              onClick={() => {
                setQuery("");
                setStatus("all");
              }}
            >
              Show all entries
            </button>
          )}
        </div>
      ) : (
        <div className="fp-panel fp-panel-flush">
          <div className="fp-list">
            {filtered.map((h) => {
              const done = h.status === "done";
              const failed = h.status === "failed";
              return (
                <div className="fp-hrow" key={h.id}>
                  <span className={`fp-job-ic${done ? " fp-job-ic-ok" : failed ? " fp-job-ic-err" : ""}`}>
                    {done ? <CheckCircle2 size={19} /> : failed ? <XCircle size={19} /> : <Ban size={18} />}
                  </span>
                  <div className="fp-qrow-main">
                    <div className="fp-qrow-top">
                      <span className="fp-qrow-name" title={h.inputs.join("\n")}>
                        {h.title}
                      </span>
                      <span className={`fp-status${done ? " fp-status-ok" : failed ? " fp-status-err" : ""}`}>{statusLabel(h.status)}</span>
                    </div>
                    <span className="fp-row-meta">
                      {plainOperation(h.label)} · {formatTime(h.finished_at)} · took {formatDuration(h.started_at, h.finished_at)}
                      {h.bytes_in > 0 && h.bytes_out > 0 ? ` · ${formatBytes(h.bytes_in)} → ${formatBytes(h.bytes_out)}` : h.bytes_in > 0 ? ` · ${formatBytes(h.bytes_in)}` : ""}
                    </span>
                    {h.error ? (
                      <span className="fp-qrow-line fp-qrow-line-err">{h.error}</span>
                    ) : h.message ? (
                      <span className="fp-qrow-line">{h.message}</span>
                    ) : null}
                  </div>
                  <div className="fp-qrow-actions">
                    {h.outputs.length > 0 && (
                      <button
                        className="fp-btn fp-btn-secondary fp-btn-sm"
                        onClick={() => void api.openInExplorer(h.outputs[0], h.operation !== "archive_extract").catch((e) => setMsg({ kind: "error", text: errorText(e) }))}
                      >
                        <FolderOpen size={14} /> {h.operation === "archive_extract" ? "Open folder" : "Show file"}
                      </button>
                    )}
                    <button className="fp-btn fp-btn-ghost fp-btn-sm" onClick={() => void removeEntry(h.id)} title={`Remove ${h.title} from History`}>
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Clear all history?"
          text="Every entry in History is removed from this PC. Your files and the Queue stay as they are. This cannot be undone."
          confirmLabel="Clear history"
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={async () => {
            try {
              await api.clearHistory();
              await refreshHistory();
              setConfirmClear(false);
              setMsg({ kind: "success", text: "History cleared." });
            } catch (e) {
              setConfirmClear(false);
              setMsg({ kind: "error", text: `History was not cleared: ${errorText(e)}` });
            }
          }}
        />
      )}
    </>
  );
}

