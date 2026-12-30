import { useState } from "react";
import { Play, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../api/client";
import type { JobRequest, OptimizeParams } from "../api/types";
import { FileCards, FileTable, OutputDirField, pickFiles } from "../components/ui";
import { useApp } from "../store";
import { makeId } from "../utils";

export function Optimizer() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.files.optimizer);
  const addFiles = useApp((s) => s.addFiles);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const pushToast = useApp((s) => s.pushToast);

  const [preset, setPreset] = useState(settings.compression.preset || "balanced");
  const [advanced, setAdvanced] = useState(settings.workspaces.optimizer.show_advanced);
  const [imageQuality, setImageQuality] = useState(settings.compression.image_quality);
  const [imageScale, setImageScale] = useState("");
  const [audioBitrate, setAudioBitrate] = useState(settings.compression.audio_bitrate_kbps);
  const [videoCrf, setVideoCrf] = useState(settings.compression.video_crf);
  const [pdfMeta, setPdfMeta] = useState(settings.compression.pdf_remove_metadata);
  const [outputDir, setOutputDir] = useState(settings.workspaces.converter.output_dir);
  const [busy, setBusy] = useState(false);

  const kinds = capabilities?.optimize_kinds ?? ["image", "pdf"];
  const supported = files.filter((f) => !f.is_dir && kinds.includes(f.kind));
  const skipped = files.length - supported.length;

  const add = async () => {
    const paths = await pickFiles("Choose files to optimize");
    if (paths.length === 0) return;
    const added = await addFiles("optimizer", paths);
    if (added === 0) pushToast("info", "No new files were added.");
  };

  const start = async () => {
    if (supported.length === 0) {
      pushToast("error", "No file in the list can be optimized on this computer.");
      return;
    }
    if (skipped > 0) {
      pushToast("warning", `${skipped} file(s) are skipped: optimization works for images, PDF, audio and video.`);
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
      const ids = await api.enqueueJobs(request);
      pushToast("success", `${ids.length} optimization task(s) added to the queue.`);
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
          <SlidersHorizontal size={15} /> File Optimizer
          <div className="spacer" />
          <button className="btn small" onClick={() => void add()}>
            <Upload size={14} /> Add files
          </button>
          <button className="btn small ghost" disabled={files.length === 0} onClick={() => clearFiles("optimizer")}>
            <Trash2 size={14} /> Clear list
          </button>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field">
            <label>Preset</label>
            <select className="select" value={preset} onChange={(e) => setPreset(e.target.value)} style={{ minWidth: 170 }}>
              <option value="max_quality">Max quality</option>
              <option value="balanced">Balanced</option>
              <option value="max_compression">Max compression</option>
              <option value="custom">Custom…</option>
            </select>
          </div>
          <OutputDirField value={outputDir} onChange={setOutputDir} />
          <button className="btn" onClick={() => setAdvanced((v) => !v)}>
            {advanced ? "Hide advanced" : "Advanced"}
          </button>
          <button className="btn primary" disabled={busy || files.length === 0} onClick={() => void start()}>
            <Play size={15} /> Optimize {files.length > 0 ? `${files.length} file(s)` : ""}
          </button>
        </div>

        {advanced && (
          <div className="grid grid-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label>Image quality ({imageQuality})</label>
              <input
                type="range"
                min={1}
                max={100}
                value={imageQuality}
                disabled={preset !== "custom"}
                onChange={(e) => setImageQuality(Number(e.target.value))}
              />
              <span className="hint">JPEG/WebP-style quality for images. Lower = smaller.</span>
            </div>
            <div className="field">
              <label>Image downscale % (optional)</label>
              <input
                className="input"
                type="number"
                min={10}
                max={99}
                placeholder="No downscale"
                value={imageScale}
                disabled={preset !== "custom"}
                onChange={(e) => setImageScale(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Audio bitrate (kbps)</label>
              <input
                className="input"
                type="number"
                min={32}
                max={320}
                value={audioBitrate}
                disabled={preset !== "custom"}
                onChange={(e) => setAudioBitrate(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Video CRF ({videoCrf})</label>
              <input
                type="range"
                min={18}
                max={40}
                value={videoCrf}
                disabled={preset !== "custom"}
                onChange={(e) => setVideoCrf(Number(e.target.value))}
              />
              <span className="hint">Higher CRF = smaller file, lower quality.</span>
            </div>
            <div className="field">
              <label>PDF metadata</label>
              <label className="row small" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={pdfMeta} onChange={(e) => setPdfMeta(e.target.checked)} /> Remove metadata and
                compress streams
              </label>
            </div>
          </div>
        )}

        <div className="panel-sub" style={{ marginTop: 9 }}>
          Optimization never overwrites the original. If a file cannot get smaller, the task fails with the exact numbers
          and no output file is kept. Presets: max quality (light touch), balanced, max compression (smaller output,
          optional downscale for images and 720p for video).
        </div>
      </div>

      {files.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <SlidersHorizontal size={28} />
            <div>No files yet. Add images, PDF, audio or video files.</div>
          </div>
        </div>
      ) : (
        <div className="panel">
          {cards ? (
            <FileCards
              entries={files}
              onRemove={(p) => removeFile("optimizer", p)}
              status={(e) =>
                kinds.includes(e.kind) ? <span className="badge ok">Supported</span> : <span className="badge warn">Skipped</span>
              }
            />
          ) : (
            <FileTable
              entries={files}
              onRemove={(p) => removeFile("optimizer", p)}
              status={(e) =>
                kinds.includes(e.kind) ? <span className="badge ok">Supported</span> : <span className="badge warn">Not supported</span>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
