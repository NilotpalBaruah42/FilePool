import { useState } from "react";
import {
  Archive,
  CheckCircle2,
  FolderOpen,
  Gauge,
  Info,
  ListChecks,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { formatBytes, formatTime, kindLabel } from "../utils";
import { pickFiles, pickFolders } from "../components/ui";
import type { WorkspaceId } from "../api/types";

export function Dashboard() {
  const settings = useApp((s) => s.settings)!;
  const capabilities = useApp((s) => s.capabilities);
  const appInfo = useApp((s) => s.appInfo);
  const recent = useApp((s) => s.recent);
  const history = useApp((s) => s.history);
  const queue = useApp((s) => s.queue);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const addFiles = useApp((s) => s.addFiles);
  const setArchiveView = useApp((s) => s.setArchiveView);
  const pushToast = useApp((s) => s.pushToast);
  const refreshCapabilities = useApp((s) => s.refreshCapabilities);
  const refreshRecent = useApp((s) => s.refreshRecent);

  const [qaFormat, setQaFormat] = useState(settings.archive.default_format);
  const [checking, setChecking] = useState(false);

  const widgets = settings.workspaces.dashboard.widgets;
  const dash = settings.workspaces.dashboard;
  const done = history.filter((h) => h.status === "done");
  const failed = history.filter((h) => h.status === "failed");
  const saved = done.reduce((acc, h) => acc + Math.max(0, h.bytes_in - h.bytes_out), 0);
  const running = queue.filter((t) => t.status === "running" || t.status === "queued").length;

  const go = (w: WorkspaceId) => setWorkspace(w);

  const quickArchive = async () => {
    const files = await pickFiles("Choose files for the archive");
    const folders = await pickFolders("Choose folders for the archive (optional)");
    const all = [...files, ...folders];
    if (all.length === 0) return;
    const added = await addFiles("archive", all);
    setArchiveView("create");
    go("archive");
    if (added > 0) pushToast("info", `${added} item(s) ready for a .${qaFormat} archive.`);
  };

  const widget = (id: string) => {
    switch (id) {
      case "quick_actions":
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <Sparkles size={15} /> Quick actions
            </div>
            <div className="row">
              <button className="btn" onClick={() => go("converter")}>
                <Upload size={15} /> Convert files
              </button>
              <button className="btn" onClick={() => go("optimizer")}>
                <SlidersHorizontal size={15} /> Optimize files
              </button>
              <button className="btn" onClick={() => go("enhancer")}>
                <Sparkles size={15} /> Enhance / expand
              </button>
              <button className="btn" onClick={() => { setArchiveView("create"); go("archive"); }}>
                <Archive size={15} /> Create archive
              </button>
              <button className="btn" onClick={() => { setArchiveView("extract"); go("archive"); }}>
                <FolderOpen size={15} /> Extract archive
              </button>
            </div>
          </div>
        );
      case "drop":
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <Upload size={15} /> Drop zone
            </div>
            <div className="dropzone">
              Drag files from Windows Explorer and drop them anywhere on this window.
              <br />
              Files go to the workspace you have open. Open File Converter, File Optimizer, Enhance / Expand or Archive
              Manager first, or drop here to send files to File Converter.
            </div>
          </div>
        );
      case "statistics":
        if (!dash.statistics_visible) return null;
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <Gauge size={15} /> Statistics
            </div>
            <div className="grid grid-4">
              <div className="stat">
                <span className="value">{done.length}</span>
                <span className="label">Tasks done</span>
              </div>
              <div className="stat">
                <span className="value">{failed.length}</span>
                <span className="label">Tasks failed</span>
              </div>
              <div className="stat">
                <span className="value">{formatBytes(saved)}</span>
                <span className="label">Data reduced</span>
              </div>
              <div className="stat">
                <span className="value">{running}</span>
                <span className="label">In queue</span>
              </div>
            </div>
            <div className="panel-sub" style={{ marginTop: 8 }}>
              Data reduced compares input and output sizes of completed tasks. It is never a guess.
            </div>
          </div>
        );
      case "engines": {
        const info = capabilities?.engines;
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <Info size={15} /> Engine status
              <div className="spacer" />
              <button
                className="btn small"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  await refreshCapabilities();
                  await new Promise((r) => window.setTimeout(r, 250));
                  setChecking(false);
                }}
              >
                <RefreshCw size={13} /> Recheck
              </button>
            </div>
            <div className="col">
              <div className="row-between">
                <span>FFmpeg (audio and video)</span>
                {info?.ffmpeg_available ? (
                  <span className="badge ok" title={info.ffmpeg_path ?? ""}>
                    <CheckCircle2 size={12} /> Found
                  </span>
                ) : (
                  <span className="badge warn">Not found</span>
                )}
              </div>
              {info?.ffmpeg_version && <div className="small muted ellipsis">{info.ffmpeg_version}</div>}
              <div className="row-between">
                <span>LibreOffice (Office documents, e-books)</span>
                {info?.libreoffice_available ? (
                  <span className="badge ok" title={info.libreoffice_path ?? ""}>
                    <CheckCircle2 size={12} /> Found
                  </span>
                ) : (
                  <span className="badge warn">Not found</span>
                )}
              </div>
              <div className="panel-sub">
                Built-in engines (images, PDF, text, spreadsheets, archives) always work offline. FFmpeg, FFprobe,
                7-Zip and LibreOffice are optional and must be installed by you. FFmpeg is needed for audio and video
                files, 7-Zip for faster RAR work, and LibreOffice for Word, Excel, PowerPoint and e-book conversions.
                Check or set paths in Settings → Processing Engine.
              </div>
            </div>
          </div>
        );
      }
      case "recent_files":
        if (!dash.recent_files_visible) return null;
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <FolderOpen size={15} /> Recent files
              <div className="spacer" />
              {recent.length > 0 && (
                <button
                  className="btn small ghost"
                  onClick={async () => {
                    await api.clearRecent();
                    await refreshRecent();
                  }}
                >
                  <Trash2 size={13} /> Clear
                </button>
              )}
            </div>
            {recent.length === 0 ? (
              <div className="panel-sub">Files you process appear here. Nothing is uploaded.</div>
            ) : (
              <div className="table-wrap list-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th className="num">Size</th>
                      <th>Last used</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((r) => (
                      <tr key={r.path}>
                        <td>
                          <div className="ellipsis" style={{ maxWidth: 340 }} title={r.path}>
                            {r.name}
                          </div>
                        </td>
                        <td>
                          <span className="badge">{kindLabel(r.kind)}</span>
                        </td>
                        <td className="num">{formatBytes(r.size)}</td>
                        <td>{formatTime(r.used_at)}</td>
                        <td className="num">
                          <button
                            className="btn small ghost"
                            title="Show in Explorer"
                            onClick={() => {
                              api.openInExplorer(r.path, true).catch((e) => pushToast("error", errorText(e)));
                            }}
                          >
                            <FolderOpen size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      case "recent_operations":
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <ListChecks size={15} /> Recent operations
              <div className="spacer" />
              <button className="btn small ghost" onClick={() => go("history")}>
                Open history
              </button>
            </div>
            {history.length === 0 ? (
              <div className="panel-sub">Completed tasks appear here with their real result.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>File</th>
                      <th>Operation</th>
                      <th>Result</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice(0, 5).map((h) => (
                      <tr key={h.id}>
                        <td>
                          <div className="ellipsis" style={{ maxWidth: 300 }} title={h.title}>
                            {h.title}
                          </div>
                        </td>
                        <td>{h.label}</td>
                        <td>
                          <span className={`badge ${h.status === "done" ? "ok" : h.status === "failed" ? "err" : ""}`}>
                            {h.status === "done" ? "Done" : h.status === "failed" ? "Failed" : "Cancelled"}
                          </span>
                        </td>
                        <td>{formatTime(h.finished_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      case "quick_archive":
        return (
          <div className="panel" key={id}>
            <div className="panel-title">
              <Archive size={15} /> Quick archive
            </div>
            <div className="row">
              <select className="select" value={qaFormat} onChange={(e) => setQaFormat(e.target.value)}>
                {(capabilities?.archive_create_formats ?? ["zip"]).map((f) => (
                  <option key={f} value={f}>
                    .{f}
                  </option>
                ))}
              </select>
              <button className="btn primary" onClick={() => void quickArchive()}>
                <Archive size={15} /> Choose files and folders…
              </button>
            </div>
            <div className="panel-sub" style={{ marginTop: 8 }}>
              The files open in Archive Manager → Create. You can add a password and a name there before you start.
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="page">
      <div className="panel">
        <div className="row-between">
          <div>
            <div style={{ fontSize: 19, fontWeight: 700 }}>FilePool</div>
            <div className="panel-sub" style={{ maxWidth: 680 }}>
              Convert, optimize, enhance and archive files on this computer. No cloud, no account, no telemetry, no
              background service. Your files never leave this computer.
            </div>
          </div>
          <div className="row">
            <span className="badge">Offline</span>
            {appInfo?.portable && <span className="badge">Portable</span>}
            <span className="badge">v{appInfo?.version ?? "0.1.0"}</span>
          </div>
        </div>
      </div>
      {widgets.map((w) => widget(w))}
    </div>
  );
}
