// Working state (W1) and Done state (D1) for a run started from a task or a tool.
import { ArrowRight, CheckCircle2, Clock, FolderOpen, X, XCircle } from "lucide-react";
import type { TaskItem } from "../api/types";
import { api, errorText } from "../api/client";
import { useApp } from "../store";
import { basename, formatBytes } from "../utils";
import { plainError, plural, workingTitle, type TaskId } from "./model";

const TASK_OF_OPERATION: Record<string, TaskId> = {
  convert: "convert",
  optimize: "optimize",
  enhance: "enhance",
  archive_create: "archive",
  archive_extract: "archive",
  archive_test: "archive",
};

function runTitle(operationType: string, originTask?: TaskId): string {
  const task = originTask ?? TASK_OF_OPERATION[operationType];
  if (!task) return "Working on your files…";
  return workingTitle(task, operationType === "archive_extract");
}

export function WorkingScreen() {
  const run = useApp((s) => s.run);
  const cancelRun = useApp((s) => s.cancelRun);
  if (!run) return null;

  const opType = run.lastRuns[Object.keys(run.lastRuns)[0] ?? ""]?.operation.type ?? "";
  const originTask = run.origin.kind === "task" ? run.origin.task : undefined;
  const total = run.liveTasks.length || run.activeIds.length || 1;
  const finished = run.liveTasks.filter((t) => ["done", "failed", "cancelled"].includes(t.status)).length;
  const current = Math.min(finished + 1, total);
  const progress =
    run.liveTasks.length > 0
      ? Math.round(
          (run.liveTasks.reduce((acc, t) => acc + (t.status === "done" ? 100 : Math.max(0, Math.min(100, t.progress))), 0) / run.liveTasks.length),
        )
      : 0;

  return (
    <>
      <div className="fp-head">
        <h2 className="fp-heading">{runTitle(opType, originTask)}</h2>
        <p className="fp-head-sub">Keep this window open. Everything stays on this PC.</p>
      </div>

      <section className="fp-panel" aria-live="polite">
        <div className="fp-progress-head">
          <span className="fp-progress-label">{total === 1 ? "Working on your file" : `Working on file ${current} of ${total}`}</span>
          <span className="fp-progress-pct">{progress}%</span>
        </div>
        <div className="fp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className="fp-progress-fill" style={{ width: `${Math.max(3, progress)}%` }} />
        </div>
        <div className="fp-jobs">
          {run.liveTasks.map((t) => (
            <JobRow key={t.id} task={t} />
          ))}
          {run.liveTasks.length === 0 && <p className="fp-help">Starting the task…</p>}
        </div>
      </section>

      <div className="fp-bar">
        <span className="fp-bar-text">Cancel stops after the current file. No old file is changed.</span>
        <span className="fp-spacer" />
        <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void cancelRun()}>
          <X size={15} /> Cancel
        </button>
      </div>
    </>
  );
}

function JobRow({ task }: { task: TaskItem }) {
  const done = task.status === "done";
  const running = task.status === "running";
  const input = task.inputs[0] ?? task.title;
  const out = done && task.outputs[0] ? task.outputs[0] : "";
  const label = out ? `${basename(input)} → ${basename(out)}` : basename(input) || task.title;
  return (
    <div className="fp-job">
      <span className={`fp-job-ic${done ? " fp-job-ic-done" : running ? " fp-job-ic-run" : ""}`}>
        {done ? <CheckCircle2 size={19} /> : running ? <ArrowRight size={18} /> : <Clock size={18} />}
      </span>
      <span className="fp-job-name" title={input}>
        {label}
      </span>
      <span className="fp-spacer" />
      <span className={`fp-job-state${done ? " fp-job-state-done" : running ? " fp-job-state-run" : ""}`}>
        {done ? "Done" : running ? "Working…" : task.status === "failed" ? "Not made" : task.status === "cancelled" ? "Cancelled" : "Waiting"}
      </span>
    </div>
  );
}

export function DoneScreen() {
  const run = useApp((s) => s.run);
  const clearRun = useApp((s) => s.clearRun);
  const doMoreFiles = useApp((s) => s.doMoreFiles);
  const navigate = useApp((s) => s.navigate);
  const retryInput = useApp((s) => s.retryInput);
  const say = useApp((s) => s.say);
  if (!run) return null;

  type Row = { key: string; name: string; output: string | null; ok: boolean; reason: string; input: string; from: string; size: number };
  const rows: Row[] = [];
  for (const t of run.resultTasks) {
    const input = t.inputs[0] ?? "";
    if (t.status === "done") {
      const outputs = t.outputs.length > 0 ? t.outputs : [""];
      outputs.forEach((o, i) => {
        rows.push({
          key: `${t.id}-${i}`,
          name: o ? basename(o) : t.title,
          output: o || null,
          ok: true,
          reason: "",
          input,
          from: input ? basename(input) : t.title,
          size: t.bytes_out || t.bytes_in,
        });
      });
    } else {
      rows.push({
        key: t.id,
        name: input ? basename(input) : t.title,
        output: null,
        ok: false,
        reason: t.status === "cancelled" ? "The task was cancelled." : plainError(t.error ?? t.message),
        input,
        from: input ? basename(input) : t.title,
        size: t.bytes_in,
      });
    }
  }
  const okCount = rows.filter((r) => r.ok).length;
  const failCount = rows.length - okCount;
  const heading =
    failCount === 0
      ? `${okCount} ${plural(okCount, "file", "files")} ready.`
      : okCount === 0
        ? "FilePool could not finish these files."
        : `${okCount} of ${rows.length} files ready.`;
  const sub = failCount === 0 ? "Saved next to your old files." : okCount > 0 ? "Good files are saved next to your old files." : "No new file was made. Your old files are unchanged.";
  let shownPrimary = false;

  return (
    <>
      <div className="fp-head">
        <h2 className="fp-heading">{heading}</h2>
        <p className="fp-head-sub">{sub}</p>
      </div>

      <div className="fp-done-list" aria-live="polite">
        {rows.map((r) => {
          const primary = r.ok && !shownPrimary;
          if (primary) shownPrimary = true;
          return (
            <div className={`fp-done-row${r.ok ? "" : " fp-done-row-failed"}`} key={r.key}>
              <span className={`fp-done-ic${r.ok ? "" : " fp-done-ic-failed"}`}>{r.ok ? <CheckCircle2 size={20} /> : <XCircle size={20} />}</span>
              <div className="fp-done-text">
                <span className="fp-done-name">{r.ok ? r.name : `${r.name} was not made`}</span>
                {r.ok ? (
                  <span className="fp-done-meta">
                    from {r.from} · {formatBytes(r.size)}
                  </span>
                ) : (
                  <span className="fp-done-reason">{r.reason}</span>
                )}
              </div>
              <div className="fp-done-actions">
                {r.ok && r.output && (
                  <>
                    <button
                      className={`fp-btn fp-btn-sm ${primary ? "fp-btn-primary" : "fp-btn-secondary"}`}
                      onClick={() => void api.openInExplorer(r.output!, true).catch((e) => say("error", errorText(e)))}
                    >
                      <FolderOpen size={15} /> Show file
                    </button>
                    <button
                      className="fp-btn fp-btn-secondary fp-btn-sm"
                      onClick={() => void api.openInExplorer(r.output!, false).catch((e) => say("error", errorText(e)))}
                    >
                      Open folder
                    </button>
                  </>
                )}
                {!r.ok && r.input && (
                  <button className="fp-btn fp-btn-secondary fp-btn-sm" onClick={() => void retryInput(r.input)}>
                    Try again
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <p className="fp-help">No result came back from the task.</p>}
      </div>

      <div className="fp-bar">
        <span className="fp-bar-text">Nothing was overwritten. Your old files are unchanged.</span>
        <span className="fp-spacer" />
        <button
          className="fp-btn fp-btn-ghost fp-btn-sm"
          onClick={() => {
            clearRun();
            navigate({ kind: "history" });
          }}
        >
          <Clock size={15} /> Open History
        </button>
        <button className="fp-btn fp-btn-secondary fp-btn-lg" onClick={doMoreFiles}>
          Do more files
        </button>
      </div>
    </>
  );
}

