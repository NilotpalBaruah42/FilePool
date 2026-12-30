import { useState } from "react";
import { AlertTriangle, Play, Sparkles, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../api/client";
import type { EnhanceParams, JobRequest } from "../api/types";
import { FileCards, FileTable, OutputDirField, pickFiles } from "../components/ui";
import { useApp } from "../store";
import { makeId, mbToBytes } from "../utils";

export function Enhancer() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.files.enhancer);
  const addFiles = useApp((s) => s.addFiles);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const pushToast = useApp((s) => s.pushToast);

  const [mode, setMode] = useState(settings.enhancement.mode || "quality");
  const [scale, setScale] = useState(settings.enhancement.scale_percent);
  const [filter, setFilter] = useState(settings.enhancement.filter || "lanczos");
  const [imageQuality, setImageQuality] = useState(settings.enhancement.image_quality);
  const [targetMb, setTargetMb] = useState(String(settings.enhancement.target_size_mb));
  const [outputDir, setOutputDir] = useState(settings.workspaces.converter.output_dir);
  const [busy, setBusy] = useState(false);

  const kinds = capabilities?.enhance_kinds ?? ["image"];
  const supported = files.filter((f) => {
    if (f.is_dir) return false;
    if (mode === "padding") return true;
    return kinds.includes(f.kind);
  });
  const skipped = files.length - supported.length;
  const targetBytes = mbToBytes(Number.parseFloat(targetMb));

  const add = async () => {
    const paths = await pickFiles("Choose files to enhance");
    if (paths.length === 0) return;
    const added = await addFiles("enhancer", paths);
    if (added === 0) pushToast("info", "No new files were added.");
  };

  const start = async () => {
    if (supported.length === 0) {
      pushToast("error", "No file in the list can be used with this mode on this computer.");
      return;
    }
    if (mode !== "padding" && !Number.isFinite(targetMb)) {
      pushToast("error", "Enter a valid target size in MB.");
      return;
    }
    if (mode !== "padding" && skipped > 0) {
      pushToast(
        "warning",
        `${skipped} file(s) are skipped: ${mode === "quality" ? "quality enhancement" : "size enhancement"} works for ${
          mode === "quality" ? "images, audio and video" : "images, audio and video"
        }. Use Padding mode for other files.`,
      );
    }
    let params: EnhanceParams;
    if (mode === "quality") {
      params = { mode: "quality", scale_percent: scale, filter, image_quality: imageQuality };
    } else if (mode === "size") {
      params = { mode: "size", target_bytes: targetBytes, image_quality: imageQuality };
    } else {
      params = { mode: "padding", target_bytes: targetBytes };
    }
    const request: JobRequest = {
      id: makeId(),
      operation: { type: "enhance", ...params },
      inputs: supported.map((f) => f.path),
      output_dir: outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.file_handling.overwrite_existing,
    };
    setBusy(true);
    try {
      const ids = await api.enqueueJobs(request);
      pushToast("success", `${ids.length} enhancement task(s) added to the queue.`);
    } catch (e) {
      pushToast("error", errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const cards = settings.workspaces.converter.layout === "cards";

  return (
    <div className="page">
      <div className="panel">
        <div className="panel-title">
          <Sparkles size={15} /> Enhance / Expand
          <div className="spacer" />
          <button className="btn small" onClick={() => void add()}>
            <Upload size={14} /> Add files
          </button>
          <button className="btn small ghost" disabled={files.length === 0} onClick={() => clearFiles("enhancer")}>
            <Trash2 size={14} /> Clear list
          </button>
        </div>

        <div className="tabs">
          <button className={`tab${mode === "quality" ? " active" : ""}`} onClick={() => setMode("quality")}>
            Quality
          </button>
          <button className={`tab${mode === "size" ? " active" : ""}`} onClick={() => setMode("size")}>
            Size target
          </button>
          <button className={`tab${mode === "padding" ? " active" : ""}`} onClick={() => setMode("padding")}>
            Padding (artificial)
          </button>
        </div>

        {mode === "quality" && (
          <>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div className="field">
                <label>Scale (%)</label>
                <input
                  className="input num"
                  type="number"
                  min={100}
                  max={800}
                  value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Resampling filter</label>
                <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="lanczos">Lanczos (sharpest)</option>
                  <option value="bicubic">Bicubic</option>
                  <option value="bilinear">Bilinear</option>
                  <option value="nearest">Nearest neighbor</option>
                </select>
              </div>
              <div className="field">
                <label>Image quality ({imageQuality})</label>
                <input
                  type="range"
                  min={60}
                  max={100}
                  value={imageQuality}
                  onChange={(e) => setImageQuality(Number(e.target.value))}
                />
              </div>
              <OutputDirField value={outputDir} onChange={setOutputDir} />
              <button className="btn primary" disabled={busy || files.length === 0} onClick={() => void start()}>
                <Play size={15} /> Start
              </button>
            </div>
            <div className="panel-sub" style={{ marginTop: 9 }}>
              Images are upscaled with real resampling at 100–800%. Audio is re-encoded at a high bitrate and video at a
              low CRF. This does not invent detail: no AI upscaling is used. Settings → Enhancement sets the defaults for
              audio bitrate and video CRF.
            </div>
          </>
        )}

        {mode === "size" && (
          <>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div className="field">
                <label>Target size (MB)</label>
                <input
                  className="input"
                  type="number"
                  min={0.01}
                  step={0.1}
                  value={targetMb}
                  onChange={(e) => setTargetMb(e.target.value)}
                  style={{ width: 130 }}
                />
              </div>
              <div className="field">
                <label>Image quality ({imageQuality})</label>
                <input
                  type="range"
                  min={60}
                  max={100}
                  value={imageQuality}
                  onChange={(e) => setImageQuality(Number(e.target.value))}
                />
              </div>
              <OutputDirField value={outputDir} onChange={setOutputDir} />
              <button className="btn primary" disabled={busy || files.length === 0 || targetBytes <= 0} onClick={() => void start()}>
                <Play size={15} /> Start
              </button>
            </div>
            <div className="banner info" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} color="var(--accent)" />
              <div>
                Size target adds real data: more quality and more pixels for images, a higher bitrate for audio and video.
                The result aims for {targetBytes > 0 ? `${(targetBytes / 1024 / 1024).toFixed(2)} MB` : "the target"} and
                reports the real size reached. The file must already be smaller than the target. Lossless audio (WAV,
                FLAC) and other file types need Padding mode.
              </div>
            </div>
          </>
        )}

        {mode === "padding" && (
          <>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div className="field">
                <label>Target size (MB)</label>
                <input
                  className="input"
                  type="number"
                  min={0.01}
                  step={0.1}
                  value={targetMb}
                  onChange={(e) => setTargetMb(e.target.value)}
                  style={{ width: 130 }}
                />
              </div>
              <OutputDirField value={outputDir} onChange={setOutputDir} />
              <button className="btn primary" disabled={busy || files.length === 0 || targetBytes <= 0} onClick={() => void start()}>
                <Play size={15} /> Start
              </button>
            </div>
            <div className="banner warn" style={{ marginTop: 10 }}>
              <AlertTriangle size={16} color="var(--warning)" />
              <div>
                <b>Padding is artificial.</b> It adds zero bytes after the real file data and a clear marker line
                (FILEPOOL-ARTIFICIAL-PADDING-BEGIN / END). It does not improve quality or add playable data. The original
                file stays unchanged. This is for workflows that require a minimum file size. It works with any file type.
              </div>
            </div>
          </>
        )}
      </div>

      {files.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <Sparkles size={28} />
            <div>No files yet. Add files to enhance or expand.</div>
          </div>
        </div>
      ) : (
        <div className="panel">
          {cards ? (
            <FileCards
              entries={files}
              onRemove={(p) => removeFile("enhancer", p)}
              status={(e) =>
                mode === "padding" || kinds.includes(e.kind) ? (
                  <span className="badge ok">Supported</span>
                ) : (
                  <span className="badge warn">Use Padding mode</span>
                )
              }
            />
          ) : (
            <FileTable
              entries={files}
              onRemove={(p) => removeFile("enhancer", p)}
              status={(e) =>
                mode === "padding" || kinds.includes(e.kind) ? (
                  <span className="badge ok">Supported</span>
                ) : (
                  <span className="badge warn">Not supported in this mode</span>
                )
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
