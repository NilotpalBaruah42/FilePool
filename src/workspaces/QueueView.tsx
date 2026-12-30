import { useState } from "react";
import { Ban, FolderOpen, ListChecks, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";
import { api, errorText } from "../api/client";
import type { TaskItem } from "../api/types";
import { useApp } from "../store";
import { formatBytes, formatTime, statusLabel } from "../utils";

export function QueueView() {
  const queue = useApp((s) => s.queue);
  const refreshQueue = useApp((s) => s.refreshQueue);
  const pushToast = useApp((s) => s.pushToast);
  const [paused, setPaused] = useState(false);

  const counts = {
    queued: queue.filter((t) => t.status === "queued").length,
    running: queue.filter((t) => t.status === "running").length,
    done: queue.filter((t) => t.status === "done").length,
    failed: queue.filter((t) => t.status === "failed").length,
    cancelled: queue.filter((t) => t.status === "cancelled").length,
  };
  const finished = counts.done + counts.failed + counts.cancelled;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) pushToast("success", ok);
    } catch (e) {
      pushToast("error", errorText(e));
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
    <div className="page">
      <div className="panel">
        <div className="panel-title">
          <ListChecks size={15} /> Processing Queue
          <div className="spacer" />
          <button className="btn small" onClick={() => void togglePause()} disabled={counts.running === 0 && counts.queued === 0}>
            {paused ? <Play size={14} /> : <Pause size={14} />} {paused ? "Resume" : "Pause"}
          </button>
          <button
            className="btn small"
            disabled={counts.running === 0 && counts.queued === 0}
            onClick={() => void run(() => api.cancelAllTasks(), "All active tasks cancelled.")}
          >
            <Ban size={14} /> Cancel all
          </button>
          <button
            className="btn small ghost"
            disabled={finished === 0}
            onClick={() => void run(() => api.clearFinishedTasks())}
          >
            <Trash2 size={14} /> Clear finished
          </button>
        </div>
        <div className="grid grid-4">
          <div className="stat">
            <span className="value">{counts.queued + counts.running}</span>
            <span className="label">Waiting / running</span>
          </div>
          <div className="stat">
            <span className="value">{counts.done}</span>
            <span className="label">Done</span>
          </div>
          <div className="stat">
            <span className="value">{counts.failed}</span>
            <span className="label">Failed</span>
          </div>
          <div className="stat">
            <span className="value">{counts.cancelled}</span>
            <span className="label">Cancelled</span>
          </div>
        </div>
        <div className="panel-sub" style={{ marginTop: 9 }}>
          Tasks run in parallel up to the CPU mode limit in Settings → Processing Engine. Pause stops new tasks from
          starting; running tasks finish or can be cancelled individually. No worker threads exist while the queue is
          empty.
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <ListChecks size={28} />
            <div>The queue is empty.</div>
            <div className="small muted">Start a task in Converter, Optimizer, Enhance or Archive Manager.</div>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File / job</th>
                  <th>Operation</th>
                  <th className="num">Size</th>
                  <th style={{ minWidth: 190 }}>Progress</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {queue.map((t) => (
                  <TaskRow key={t.id} task={t} onAction={run} refreshQueue={refreshQueue} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function TaskRow({
  task,
  onAction,
  refreshQueue,
}: {
  task: TaskItem;
  onAction: (fn: () => Promise<unknown>, ok?: string) => Promise<void>;
  refreshQueue: () => Promise<void>;
}) {
  const pushToast = useApp((s) => s.pushToast);
  const pct = Math.round(Math.max(0, Math.min(1, task.progress)) * 100);
  const badgeClass =
    task.status === "done" ? "ok" : task.status === "failed" ? "err" : task.status === "running" ? "run" : task.status === "queued" ? "warn" : "";

  return (
    <tr>
      <td>
        <div className="ellipsis" style={{ maxWidth: 280, fontWeight: 600 }} title={task.inputs.join("\n")}>
          {task.title}
        </div>
        <div className="tiny muted">Added {formatTime(task.created_at)}{task.attempts > 1 ? ` · try ${task.attempts}` : ""}</div>
      </td>
      <td>{task.operation_label}</td>
      <td className="num">
        {task.status === "done" && task.bytes_out > 0 ? (
          <>
            {formatBytes(task.bytes_in)} → {formatBytes(task.bytes_out)}
          </>
        ) : (
          formatBytes(task.bytes_in)
        )}
      </td>
      <td>
        <div className="progress" style={{ marginBottom: 4 }}>
          <span style={{ width: `${task.status === "done" ? 100 : pct}%` }} />
        </div>
        <div className="tiny muted break" style={{ maxWidth: 320 }}>
          {task.status === "failed"
            ? task.error ?? "Failed"
            : task.status === "done"
              ? task.result_message ?? task.message
              : task.status === "queued"
                ? task.message
                : `${pct}% · ${task.message}`}
        </div>
      </td>
      <td>
        <span className={`badge ${badgeClass}`}>{statusLabel(task.status)}</span>
      </td>
      <td className="num">
        <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap", gap: 4 }}>
          {(task.status === "queued" || task.status === "running") && (
            <button
              className="icon-btn"
              title="Cancel task"
              onClick={() => void onAction(() => api.cancelTask(task.id), "Task cancelled.")}
            >
              <X size={15} />
            </button>
          )}
          {task.can_retry && (task.status === "failed" || task.status === "cancelled") && (
            <button
              className="icon-btn"
              title="Retry task"
              onClick={() => void onAction(() => api.retryTask(task.id), "Task added back to the queue.")}
            >
              <RotateCcw size={15} />
            </button>
          )}
          {task.status === "done" && task.outputs.length > 0 && (
            <button
              className="icon-btn"
              title={task.kind === "archive_extract" ? "Open output folder" : "Show output in Explorer"}
              onClick={() => {
                api
                  .openInExplorer(task.outputs[0], task.kind !== "archive_extract")
                  .catch((e) => pushToast("error", errorText(e)));
              }}
            >
              <FolderOpen size={15} />
            </button>
          )}
          {task.status !== "queued" && task.status !== "running" && (
            <button
              className="icon-btn"
              title="Remove from queue"
              onClick={() => void onAction(() => api.removeTask(task.id)).then(() => refreshQueue())}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
