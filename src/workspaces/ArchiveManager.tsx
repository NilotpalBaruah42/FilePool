import { useState } from "react";
import { Archive, FilePlus2, FolderOpen, FolderPlus, Play, Search, ShieldCheck, Trash2, Upload } from "lucide-react";
import { api, errorText } from "../api/client";
import type { ArchiveExtractParams, ArchiveInfo, FileEntry, JobRequest, Settings } from "../api/types";
import { ARCHIVE_EXTS, DEFAULT_ARCHIVE_LIMITS } from "../api/types";
import { FileTable, OutputDirField, pickFiles, pickFolder, pickFolders } from "../components/ui";
import { useApp } from "../store";
import { formatBytes, makeId } from "../utils";

export function ArchiveManager() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const view = useApp((s) => s.archiveView);
  const setView = useApp((s) => s.setArchiveView);
  const files = useApp((s) => s.files.archive);
  const addFiles = useApp((s) => s.addFiles);
  const removeFile = useApp((s) => s.removeFile);
  const clearFiles = useApp((s) => s.clearFiles);
  const pushToast = useApp((s) => s.pushToast);

  const limitsFromSettings = () => ({
    max_entries: settings.archive.max_entries,
    max_total_bytes: settings.archive.max_total_mb * 1024 * 1024,
    max_ratio: settings.archive.max_ratio,
    max_depth: settings.archive.max_depth,
    max_memory_kb: DEFAULT_ARCHIVE_LIMITS.max_memory_kb,
  });

  return (
    <div className="page">
      <div className="panel">
        <div className="panel-title">
          <Archive size={15} /> Archive Manager
        </div>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button className={`tab${view === "create" ? " active" : ""}`} onClick={() => setView("create")}>
            <FilePlus2 size={14} /> Create
          </button>
          <button className={`tab${view === "extract" ? " active" : ""}`} onClick={() => setView("extract")}>
            <FolderOpen size={14} /> Extract
          </button>
          <button className={`tab${view === "browse" ? " active" : ""}`} onClick={() => setView("browse")}>
            <Search size={14} /> Browse and test
          </button>
        </div>
      </div>

      {view === "create" && (
        <CreatePanel
          files={files}
          formats={capabilities?.archive_create_formats ?? ["zip"]}
          settings={settings}
          onAddFiles={async () => {
            const paths = await pickFiles("Choose files to archive");
            if (paths.length > 0 && (await addFiles("archive", paths)) === 0) pushToast("info", "No new files were added.");
          }}
          onAddFolders={async () => {
            const paths = await pickFolders("Choose folders to archive");
            if (paths.length > 0 && (await addFiles("archive", paths)) === 0) pushToast("info", "No new files were added.");
          }}
          onRemove={(p) => removeFile("archive", p)}
          onClear={() => clearFiles("archive")}
          pushToast={pushToast}
        />
      )}
      {view === "extract" && (
        <ExtractPanel
          files={files}
          settings={settings}
          onAdd={async () => {
            const paths = await pickFiles("Choose archives to extract");
            if (paths.length > 0 && (await addFiles("archive", paths)) === 0) pushToast("info", "No new files were added.");
          }}
          onRemove={(p) => removeFile("archive", p)}
          onClear={() => clearFiles("archive")}
          pushToast={pushToast}
          limitsFromSettings={limitsFromSettings}
        />
      )}
      {view === "browse" && <BrowsePanel limitsFromSettings={limitsFromSettings} pushToast={pushToast} />}
    </div>
  );
}

type LimitsFn = () => ArchiveExtractParams["limits"];

function CreatePanel(props: {
  files: FileEntry[];
  formats: string[];
  settings: Settings;
  onAddFiles: () => Promise<void>;
  onAddFolders: () => Promise<void>;
  onRemove: (p: string) => void;
  onClear: () => void;
  pushToast: (kind: "info" | "success" | "error" | "warning", text: string) => void;
}) {
  const { files, formats, settings, onAddFiles, onAddFolders, onRemove, onClear, pushToast } = props;
  const [format, setFormat] = useState(settings.archive.default_format || "zip");
  const [password, setPassword] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [level, setLevel] = useState(settings.archive.compression_level);
  const [name, setName] = useState("");
  const [outputDir, setOutputDir] = useState(settings.workspaces.converter.output_dir);
  const [busy, setBusy] = useState(false);

  const fmt = formats.includes(format) ? format : (formats[0] ?? "zip");
  const encryptable = fmt === "zip" || fmt === "7z";

  const start = async () => {
    if (files.length === 0) {
      pushToast("error", "Add files or folders first.");
      return;
    }
    if (fmt !== "7z" && password && !encryptable) {
      pushToast("error", `Password protection is not supported for .${fmt}. Choose ZIP or 7z, or remove the password.`);
      return;
    }
    if (password && password !== confirmPw) {
      pushToast("error", "The two passwords do not match.");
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
      const ids = await api.enqueueJobs(request);
      pushToast("success", `Archive task added to the queue (${ids.length}).`);
      setPassword("");
      setConfirmPw("");
    } catch (e) {
      pushToast("error", errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="panel">
        <div className="panel-title">
          <FilePlus2 size={15} /> Create archive
          <div className="spacer" />
          <button className="btn small" onClick={() => void onAddFiles()}>
            <Upload size={14} /> Add files
          </button>
          <button className="btn small" onClick={() => void onAddFolders()}>
            <FolderPlus size={14} /> Add folder
          </button>
          <button className="btn small ghost" disabled={files.length === 0} onClick={onClear}>
            <Trash2 size={14} /> Clear list
          </button>
        </div>
        <div className="grid grid-3">
          <div className="field">
            <label>Format</label>
            <select className="select" value={fmt} onChange={(e) => setFormat(e.target.value)}>
              {formats.map((f) => (
                <option key={f} value={f}>
                  .{f}
                </option>
              ))}
            </select>
            <span className="hint">ZIP and 7z support AES encryption. RAR cannot be created.</span>
          </div>
          <div className="field">
            <label>Archive name (optional)</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Default: name of the file or folder"
            />
          </div>
          <div className="field">
            <label>Compression level ({level})</label>
            <input type="range" min={0} max={9} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
            <span className="hint">0 = store only, 9 = smallest file (slower).</span>
          </div>
          <div className="field">
            <label>Password (optional)</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={password}
              disabled={!encryptable}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={encryptable ? "Leave empty for no encryption" : `Not available for .${fmt}`}
            />
            <span className="hint">Passwords go straight to the archive engine. They are never saved or logged.</span>
          </div>
          <div className="field">
            <label>Confirm password</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              disabled={!encryptable || !password}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </div>
          <OutputDirField value={outputDir} onChange={setOutputDir} label="Save archive in" hint="Empty = same folder as the first item." />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={busy || files.length === 0} onClick={() => void start()}>
            <Play size={15} /> Create .{fmt} archive
          </button>
          <span className="panel-sub">
            {files.length} item(s) in the list. Folders are packed with their contents. Symbolic links are not followed.
          </span>
        </div>
      </div>
      {files.length > 0 && (
        <div className="panel">
          <FileTable entries={files} onRemove={onRemove} />
        </div>
      )}
    </>
  );
}

function ExtractPanel(props: {
  files: FileEntry[];
  settings: Settings;
  onAdd: () => Promise<void>;
  onRemove: (p: string) => void;
  onClear: () => void;
  pushToast: (kind: "info" | "success" | "error" | "warning", text: string) => void;
  limitsFromSettings: LimitsFn;
}) {
  const { files, settings, onAdd, onRemove, onClear, pushToast, limitsFromSettings } = props;
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState(settings.archive.extract_mode || "subfolder");
  const [destMode, setDestMode] = useState<"default" | "custom">("default");
  const [customDest, setCustomDest] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [busy, setBusy] = useState(false);

  const archives = files.filter((f) => !f.is_dir && ARCHIVE_EXTS.includes(f.ext));
  const skipped = files.length - archives.length;

  const start = async () => {
    if (archives.length === 0) {
      pushToast("error", "Add at least one archive (.zip, .7z, .rar, .tar, .gz, .bz2, .xz).");
      return;
    }
    if (destMode === "custom" && !customDest.trim()) {
      pushToast("error", "Choose a destination folder, or use the default location.");
      return;
    }
    if (skipped > 0) pushToast("warning", `${skipped} item(s) are not archives and will be skipped.`);
    const request: JobRequest = {
      id: makeId(),
      operation: {
        type: "archive_extract",
        password: password ? password : null,
        destination: destMode === "custom" && customDest.trim() ? customDest.trim() : null,
        subfolder: mode === "subfolder",
        limits: limitsFromSettings(),
      },
      inputs: archives.map((f) => f.path),
      output_dir: destMode === "default" && outputDir.trim() ? outputDir.trim() : null,
      overwrite: settings.archive.overwrite,
    };
    setBusy(true);
    try {
      const ids = await api.enqueueJobs(request);
      pushToast("success", `${ids.length} extraction task(s) added to the queue.`);
      setPassword("");
    } catch (e) {
      pushToast("error", errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="panel">
        <div className="panel-title">
          <FolderOpen size={15} /> Extract archives
          <div className="spacer" />
          <button className="btn small" onClick={() => void onAdd()}>
            <Upload size={14} /> Add archives
          </button>
          <button className="btn small ghost" disabled={files.length === 0} onClick={onClear}>
            <Trash2 size={14} /> Clear list
          </button>
        </div>
        <div className="grid grid-3">
          <div className="field">
            <label>Extract location</label>
            <select className="select" value={mode} disabled={destMode === "custom"} onChange={(e) => setMode(e.target.value)}>
              <option value="subfolder">New sub-folder named after the archive</option>
              <option value="here">Directly in the output folder</option>
            </select>
            <span className="hint">A sub-folder gets " (1)" if it already has files. Existing files are never silently replaced unless "Overwrite files" is on in Settings → Archive Management.</span>
          </div>
          <div className="field">
            <label>Destination</label>
            <select className="select" value={destMode} onChange={(e) => setDestMode(e.target.value as "default" | "custom")}>
              <option value="default">Use output folder (below)</option>
              <option value="custom">Choose a fixed folder…</option>
            </select>
            {destMode === "custom" && (
              <div className="row" style={{ flexWrap: "nowrap", marginTop: 4 }}>
                <input className="input grow" value={customDest} onChange={(e) => setCustomDest(e.target.value)} placeholder="Destination folder" />
                <button
                  className="btn small"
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
          <div className="field">
            <label>Password (only if the archive is encrypted)</label>
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Leave empty if not encrypted"
            />
            <span className="hint">Never stored or logged. A wrong password gives a clear error, never a fake result.</span>
          </div>
          {destMode === "default" && (
            <OutputDirField value={outputDir} onChange={setOutputDir} label="Output folder" hint="Empty = same folder as the archive." />
          )}
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={busy || files.length === 0} onClick={() => void start()}>
            <Play size={15} /> Extract {archives.length > 0 ? `${archives.length} archive(s)` : ""}
          </button>
          <span className="panel-sub">
            Safety limits: max {settings.archive.max_entries} entries, {settings.archive.max_total_mb} MB total, ratio{" "}
            {settings.archive.max_ratio}:1, depth {settings.archive.max_depth}. Unsafe paths (.., absolute paths, device names) and symbolic links are rejected or skipped.
          </span>
        </div>
      </div>
      {files.length > 0 && (
        <div className="panel">
          <FileTable
            entries={files}
            onRemove={onRemove}
            status={(e) =>
              !e.is_dir && ARCHIVE_EXTS.includes(e.ext) ? <span className="badge ok">Archive</span> : <span className="badge warn">Skipped</span>
            }
          />
        </div>
      )}
    </>
  );
}

function BrowsePanel(props: {
  limitsFromSettings: LimitsFn;
  pushToast: (kind: "info" | "success" | "error" | "warning", text: string) => void;
}) {
  const { limitsFromSettings, pushToast } = props;
  const settings = useApp((s) => s.settings)!;
  const [path, setPath] = useState("");
  const [password, setPassword] = useState("");
  const [info, setInfo] = useState<ArchiveInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const columns = settings.workspaces.archive.columns;
  const show = (c: string) => columns.includes(c);

  const listNow = async (archivePath = path) => {
    if (!archivePath.trim()) {
      setError("Choose an archive file first.");
      return;
    }
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.listArchive(archivePath.trim(), password ? password : null);
      setInfo(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const testArchive = async () => {
    if (!info) return;
    try {
      await api.enqueueJobs({
        id: makeId(),
        operation: { type: "archive_test", password: password ? password : null },
        inputs: [info.path],
        output_dir: null,
        overwrite: false,
      });
      pushToast("success", "Archive test added to the queue.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const extractTo = async () => {
    if (!info) return;
    const dest = await pickFolder("Choose a folder for extraction");
    if (!dest) return;
    try {
      await api.enqueueJobs({
        id: makeId(),
        operation: {
          type: "archive_extract",
          password: password ? password : null,
          destination: dest,
          subfolder: false,
          limits: limitsFromSettings(),
        },
        inputs: [info.path],
        output_dir: null,
        overwrite: settings.archive.overwrite,
      });
      pushToast("success", "Extraction task added to the queue.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const shown = info ? info.entries.slice(0, 500) : [];

  return (
    <>
      <div className="panel">
        <div className="panel-title">
          <Search size={15} /> Browse and test an archive
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field grow" style={{ minWidth: 280 }}>
            <label>Archive file</label>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <input className="input grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\path\to\archive.zip" />
              <button
                className="btn small"
                onClick={async () => {
                  const picked = await pickFiles("Choose an archive");
                  if (picked[0]) {
                    setPath(picked[0]);
                    setInfo(null);
                    setError(null);
                    await listNow(picked[0]);
                  }
                }}
              >
                <FolderOpen size={14} /> Choose…
              </button>
            </div>
          </div>
          <div className="field">
            <label>Password (if encrypted)</label>
            <input className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn primary" disabled={loading} onClick={() => void listNow()}>
            {loading ? "Reading…" : "List contents"}
          </button>
        </div>
        <div className="panel-sub" style={{ marginTop: 8 }}>
          Listing reads the archive index only. Nothing is extracted until you choose "Extract to folder…". Symbolic
          links and unsafe paths are never extracted.
        </div>
      </div>

      {error && (
        <div className="banner error">
          <ShieldCheck size={16} color="var(--error)" />
          <div>{error}</div>
        </div>
      )}

      {info && (
        <div className="panel">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div className="row">
              <span className="badge">.{info.format}</span>
              <span className="badge">{info.entry_count} entries</span>
              <span className="badge">{formatBytes(info.total_size)} unpacked</span>
              {info.total_compressed > 0 && <span className="badge">{formatBytes(info.total_compressed)} packed</span>}
              {info.encrypted && <span className="badge warn">Encrypted</span>}
              {info.truncated && <span className="badge warn">List shortened to 20,000 entries</span>}
            </div>
            <div className="row">
              <button className="btn small" onClick={() => void testArchive()}>
                <ShieldCheck size={14} /> Test archive
              </button>
              <button className="btn small primary" onClick={() => void extractTo()}>
                <FolderOpen size={14} /> Extract to folder…
              </button>
            </div>
          </div>
          <div className="table-wrap list-scroll">
            <table className="table">
              <thead>
                <tr>
                  {show("name") && <th>Name</th>}
                  {show("size") && <th className="num">Size</th>}
                  {show("compressed") && <th className="num">Compressed</th>}
                  {show("type") && <th>Type</th>}
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e, i) => (
                  <tr key={`${e.name}-${i}`}>
                    {show("name") && (
                      <td>
                        <div className="ellipsis" style={{ maxWidth: 430 }} title={e.name}>
                          {e.name}
                        </div>
                      </td>
                    )}
                    {show("size") && <td className="num">{e.is_dir ? "—" : formatBytes(e.size)}</td>}
                    {show("compressed") && <td className="num">{e.compressed_size > 0 ? formatBytes(e.compressed_size) : "—"}</td>}
                    {show("type") && <td>{e.is_dir ? "Folder" : "File"}</td>}
                    <td>{e.encrypted ? <span className="badge warn">Encrypted</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {info.entries.length > shown.length && (
            <div className="panel-sub" style={{ marginTop: 8 }}>
              Showing the first {shown.length} of {info.entry_count} entries.
            </div>
          )}
        </div>
      )}
    </>
  );
}
