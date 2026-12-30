import { useMemo, useState } from "react";
import { Download, FolderOpen, History as HistoryIcon, Search, Trash2 } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { formatBytes, formatDuration, formatTime, statusLabel } from "../utils";

export function HistoryView() {
  const history = useApp((s) => s.history);
  const refreshHistory = useApp((s) => s.refreshHistory);
  const pushToast = useApp((s) => s.pushToast);
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");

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
    try {
      const path = await save({
        title: "Export history as CSV",
        defaultPath: "filepool-history.csv",
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (!path) return;
      await api.exportHistory(path);
      pushToast("success", "History exported.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  const clearAll = async () => {
    if (!window.confirm("Clear all processing history? This cannot be undone.")) return;
    try {
      await api.clearHistory();
      await refreshHistory();
      pushToast("success", "History cleared.");
    } catch (e) {
      pushToast("error", errorText(e));
    }
  };

  return (
    <div className="page">
      <div className="panel">
        <div className="panel-title">
          <HistoryIcon size={15} /> Processing History
          <div className="spacer" />
          <button className="btn small" disabled={history.length === 0} onClick={() => void exportCsv()}>
            <Download size={14} /> Export CSV
          </button>
          <button className="btn small danger" disabled={history.length === 0} onClick={() => void clearAll()}>
            <Trash2 size={14} /> Clear history
          </button>
        </div>
        <div className="row">
          <div className="field" style={{ minWidth: 220 }}>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <Search size={15} className="muted" />
              <input
                className="input grow"
                placeholder="Search file name, operation or path"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All results</option>
              <option value="done">Done</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <span className="panel-sub">
            {filtered.length} of {history.length} entries. History stays on this computer. Passwords are never stored.
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <HistoryIcon size={28} />
            <div>{history.length === 0 ? "No processed tasks yet." : "No entries match the filter."}</div>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Finished</th>
                  <th>File / job</th>
                  <th>Operation</th>
                  <th>Result</th>
                  <th className="num">Size</th>
                  <th>Details</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((h) => (
                  <tr key={h.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <div>{formatTime(h.finished_at)}</div>
                      <div className="tiny muted">{formatDuration(h.started_at, h.finished_at)}</div>
                    </td>
                    <td>
                      <div className="ellipsis" style={{ maxWidth: 240, fontWeight: 600 }} title={h.inputs.join("\n")}>
                        {h.title}
                      </div>
                      <div className="tiny muted ellipsis" style={{ maxWidth: 240 }} title={h.inputs[0]}>
                        {h.inputs[0]}
                      </div>
                    </td>
                    <td>{h.label}</td>
                    <td>
                      <span className={`badge ${h.status === "done" ? "ok" : h.status === "failed" ? "err" : ""}`}>
                        {statusLabel(h.status)}
                      </span>
                    </td>
                    <td className="num">
                      {h.bytes_in > 0 && h.bytes_out > 0 ? (
                        <>
                          {formatBytes(h.bytes_in)} → {formatBytes(h.bytes_out)}
                        </>
                      ) : h.bytes_in > 0 ? (
                        formatBytes(h.bytes_in)
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <div className="small break" style={{ maxWidth: 300 }}>
                        {h.error ? <span style={{ color: "var(--error)" }}>{h.error}</span> : h.message ?? "—"}
                      </div>
                    </td>
                    <td className="num">
                      <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap", gap: 4 }}>
                        {h.outputs.length > 0 && (
                          <button
                            className="icon-btn"
                            title="Show output in Explorer"
                            onClick={() => {
                              api.openInExplorer(h.outputs[0], h.operation !== "archive_extract").catch((e) => pushToast("error", errorText(e)));
                            }}
                          >
                            <FolderOpen size={15} />
                          </button>
                        )}
                        <button
                          className="icon-btn"
                          title="Remove entry"
                          onClick={async () => {
                            try {
                              await api.removeHistory(h.id);
                              await refreshHistory();
                            } catch (e) {
                              pushToast("error", errorText(e));
                            }
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
