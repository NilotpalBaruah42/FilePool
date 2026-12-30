import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Download, Play, RefreshCw, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../api/client";
import type { JobRequest } from "../api/types";
import { FileCards, FileTable, OutputDirField, pickFiles } from "../components/ui";
import { useApp } from "../store";
import { engineWarning, kindLabel, makeId, mixedTargetNotice, supportsTarget, targetOptions } from "../utils";

const LIBREOFFICE_WINGET = "winget install TheDocumentFoundation.LibreOffice";

/** File kinds that need LibreOffice when their extension has no other conversion targets. */
function needsLibreOffice(kind: string): boolean {
  return kind === "document" || kind === "spreadsheet" || kind === "presentation";
}

export function Converter() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const files = useApp((s) => s.files.converter);
  const addFiles = useApp((s) => s.addFiles);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const pushToast = useApp((s) => s.pushToast);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);

  const [target, setTarget] = useState("");
  const [outputDir, setOutputDir] = useState(settings.workspaces.converter.output_dir);
  const [busy, setBusy] = useState(false);

  const conversions = capabilities?.conversions ?? {};
  const targets = useMemo(() => targetOptions(files, conversions), [files, conversions]);

  useEffect(() => {
    if (targets.length === 0) {
      if (target !== "") setTarget("");
    } else if (!targets.includes(target)) {
      // Prefer the default format from Settings for the first file type, when it is available.
      const first = files[0];
      const c = settings.conversion;
      let preferred = "";
      if (first?.kind === "image") preferred = c.image_format;
      else if (first?.kind === "audio") preferred = c.audio_format;
      else if (first?.kind === "video") preferred = c.video_format;
      else if (first?.kind === "document" || first?.kind === "pdf" || first?.kind === "spreadsheet") preferred = c.document_format;
      setTarget(targets.includes(preferred) ? preferred : targets[0]);
    }
  }, [targets, target, files, settings.conversion]);

  const add = async () => {
    const paths = await pickFiles("Choose files to convert");
    if (paths.length === 0) return;
    const added = await addFiles("converter", paths);
    if (added === 0) pushToast("info", "No new files were added.");
  };

  const supportedCount = files.filter((f) => supportsTarget(f, target, conversions)).length;
  const mixedNotice = mixedTargetNotice(files.filter((f) => !supportsTarget(f, target, conversions)), target);

  const engines = capabilities?.engines;
  const libreofficeMissing = !!engines && !engines.libreoffice_available;
  const loDep = engines?.dependencies.find((d) => d.id === "libreoffice");
  const msOfficeApps = engines?.ms_office_apps ?? [];
  // Files whose kind normally needs LibreOffice and that have no conversion target at all.
  const officeNeeded = libreofficeMissing
    ? files.filter((f) => !f.is_dir && needsLibreOffice(f.kind) && (conversions[f.ext] ?? []).length === 0)
    : [];
  const officeExts = Array.from(new Set(officeNeeded.map((f) => `.${f.ext}`)));

  const start = async () => {
    if (!target) return;
    const supported = files.filter((f) => supportsTarget(f, target, conversions));
    const skipped = files.length - supported.length;
    if (supported.length === 0) {
      pushToast("error", `No file in the list can be converted to .${target} on this computer.`);
      return;
    }
    if (skipped > 0) {
      pushToast("warning", `${skipped} file(s) are skipped: .${target} is not an available target for them.`);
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
      const ids = await api.enqueueJobs(request);
      pushToast("success", `${ids.length} conversion task(s) added to the queue.`);
    } catch (e) {
      pushToast("error", errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const warn = capabilities ? engineWarning(capabilities.engines.ffmpeg_available, capabilities.engines.libreoffice_available) : null;
  const cards = settings.workspaces.converter.layout === "cards";

  const rowStatus = (e: (typeof files)[number]) => {
    if (e.is_dir) return <span className="badge warn">Folders are skipped</span>;
    if (!target) {
      if (officeNeeded.includes(e)) {
        return (
          <span className="badge warn" title="Install LibreOffice to convert this file type">
            LibreOffice needed
          </span>
        );
      }
      return <span className="badge">Choose a target</span>;
    }
    if (supportsTarget(e, target, conversions)) {
      return <span className="badge ok">→ {target.toUpperCase()}</span>;
    }
    return (
      <span className="badge warn" title={`${kindLabel(e.kind)} files cannot be converted to .${target.toUpperCase()}`}>
        Skipped: {kindLabel(e.kind).toLowerCase()} → .{target.toUpperCase()}
      </span>
    );
  };

  return (
    <div className="page">
      <div className="panel">
        <div className="panel-title">
          <ArrowRight size={15} /> File Converter
          <div className="spacer" />
          <button className="btn small" onClick={() => void add()}>
            <Upload size={14} /> Add files
          </button>
          <button className="btn small ghost" disabled={files.length === 0} onClick={() => clearFiles("converter")}>
            <Trash2 size={14} /> Clear list
          </button>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field">
            <label>Convert to</label>
            <select
              className="select"
              value={target}
              disabled={targets.length === 0}
              onChange={(e) => setTarget(e.target.value)}
              style={{ minWidth: 160 }}
            >
              {targets.length === 0 && <option value="">No supported files yet</option>}
              {targets.map((t) => (
                <option key={t} value={t}>
                  {t.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <OutputDirField value={outputDir} onChange={setOutputDir} />
          <button
            className="btn primary"
            disabled={busy || files.length === 0 || !target || supportedCount === 0}
            onClick={() => void start()}
          >
            <Play size={15} />{" "}
            {files.length === 0
              ? "Convert"
              : supportedCount === files.length
                ? `Convert ${files.length} file(s)`
                : `Convert ${supportedCount} of ${files.length} file(s)`}
          </button>
        </div>
        <div className="panel-sub" style={{ marginTop: 9 }}>
          Targets come from the backend and only include formats that really work on this computer. Original files are
          never changed. Existing files get a number like " (1)" unless overwrite is on in Settings.
        </div>
      </div>

      {warn && <div className="banner warn">{warn}</div>}

      {officeNeeded.length > 0 && loDep && (
        <div className="panel dep-prompt" role="alert">
          <div className="panel-title">
            <AlertTriangle size={15} /> LibreOffice is needed for {officeExts.join(", ")}
          </div>
          <div className="small">
            {msOfficeApps.length > 0
              ? `Microsoft ${msOfficeApps.join(", ")} is installed, but FilePool converts these files with LibreOffice, not with Microsoft Office.`
              : "Neither LibreOffice nor Microsoft Office was found on this computer."}{" "}
            Install LibreOffice, then click Recheck engines.
          </div>
          <div className="row">
            <code>{LIBREOFFICE_WINGET}</code>
            <button
              className="btn primary small"
              onClick={() => void api.openUrl(loDep.download_url).catch((e) => pushToast("error", errorText(e)))}
            >
              <Download size={13} /> Download LibreOffice
            </button>
            <button className="btn small" onClick={() => void refreshCapabilities()}>
              <RefreshCw size={13} /> Recheck engines
            </button>
          </div>
        </div>
      )}

      {mixedNotice && (
        <div className="banner warn">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{mixedNotice}</span>
        </div>
      )}

      {files.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <Upload size={28} />
            <div>No files yet. Use "Add files" or drag files onto this window.</div>
            <div className="small muted">Documents, spreadsheets, images, PDF, audio, video and more.</div>
          </div>
        </div>
      ) : (
        <div className="panel">
          {cards ? (
            <FileCards entries={files} onRemove={(p) => removeFile("converter", p)} status={(e) => rowStatus(e)} />
          ) : (
            <FileTable entries={files} onRemove={(p) => removeFile("converter", p)} status={(e) => rowStatus(e)} />
          )}
        </div>
      )}
    </div>
  );
}

