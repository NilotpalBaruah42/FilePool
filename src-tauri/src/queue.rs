//! Batch queue. A task gets a worker thread only while it runs. When nothing runs, the
//! queue uses no threads, no timers and no CPU.

use crate::config::{ConfigManager, Settings};
use crate::error::{AppError, AppResult};
use crate::history::{HistoryRecord, HistoryStore, RecentStore};
use crate::ops;
use crate::types::{ext_of, kind_from_ext, JobRequest, Operation, Progress, RecentFile};
use crate::util::{now_unix, CancelToken};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

static TASK_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Clone, Debug)]
pub struct TaskItem {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub operation_label: String,
    pub inputs: Vec<String>,
    pub status: String,
    pub progress: f32,
    pub message: String,
    pub error: Option<String>,
    pub outputs: Vec<String>,
    pub result_message: Option<String>,
    pub bytes_in: u64,
    pub bytes_out: u64,
    pub created_at: f64,
    pub started_at: Option<f64>,
    pub finished_at: Option<f64>,
    pub attempts: u32,
    pub can_retry: bool,
}

#[derive(Clone)]
struct Payload {
    operation: Operation,
    inputs: Vec<PathBuf>,
    output_dir: Option<PathBuf>,
    overwrite: bool,
    cancel: CancelToken,
}

struct State {
    tasks: Vec<TaskItem>,
    payloads: HashMap<String, Payload>,
    paused: bool,
    running: usize,
    shutdown: bool,
}

struct Inner {
    state: Mutex<State>,
    emitter: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
    history: Arc<HistoryStore>,
    recent: Arc<RecentStore>,
    config: Arc<ConfigManager>,
    app_dir: PathBuf,
    emit_gate: Mutex<Instant>,
}

#[derive(Clone)]
pub struct Queue {
    inner: Arc<Inner>,
}

/// Number of parallel tasks for each CPU mode.
pub fn desired_concurrency(settings: &Settings) -> usize {
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2);
    match settings.processing.cpu_mode.as_str() {
        "low" => 1,
        "balanced" => (cores / 2).clamp(2, 6),
        "max" => cores.clamp(1, 32),
        "custom" => settings.processing.custom_threads.clamp(1, 128) as usize,
        _ => (cores / 2).clamp(1, 4),
    }
}

impl Queue {
    pub fn new(app_dir: PathBuf, config: Arc<ConfigManager>, history: Arc<HistoryStore>, recent: Arc<RecentStore>) -> Self {
        Queue {
            inner: Arc::new(Inner {
                state: Mutex::new(State { tasks: Vec::new(), payloads: HashMap::new(), paused: false, running: 0, shutdown: false }),
                emitter: Mutex::new(None),
                history,
                recent,
                config,
                app_dir,
                emit_gate: Mutex::new(Instant::now() - Duration::from_secs(1)),
            }),
        }
    }

    pub fn set_emitter(&self, f: impl Fn() + Send + Sync + 'static) {
        *self.inner.emitter.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(f));
    }

    fn emit_update(&self, force: bool) {
        if !force {
            let mut gate = self.inner.emit_gate.lock().unwrap_or_else(|e| e.into_inner());
            if gate.elapsed() < Duration::from_millis(100) {
                return;
            }
            *gate = Instant::now();
        } else {
            *self.inner.emit_gate.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
        }
        if let Some(f) = self.inner.emitter.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            f();
        }
    }

    pub fn snapshot(&self) -> Vec<TaskItem> {
        self.inner.state.lock().unwrap_or_else(|e| e.into_inner()).tasks.clone()
    }

    pub fn is_paused(&self) -> bool {
        self.inner.state.lock().unwrap_or_else(|e| e.into_inner()).paused
    }

    /// Adds one job. Most operations become one task per file; archive creation is one task
    /// with all inputs. Returns the new task ids.
    pub fn enqueue(&self, request: JobRequest) -> AppResult<Vec<String>> {
        if request.inputs.is_empty() {
            return Err(AppError::msg("No input files were given"));
        }
        for p in &request.inputs {
            if !p.exists() {
                return Err(AppError::msg(format!("Input not found: {}", p.display())));
            }
        }
        let is_archive_create = matches!(request.operation, Operation::ArchiveCreate(_));
        let groups: Vec<Vec<PathBuf>> = if is_archive_create {
            vec![request.inputs.clone()]
        } else {
            let files: Vec<PathBuf> = request
                .inputs
                .iter()
                .filter(|p| !p.is_dir())
                .cloned()
                .collect();
            if files.is_empty() {
                return Err(AppError::msg("Folders are not supported for this operation. Select files, or use Archive Manager for folders."));
            }
            files.into_iter().map(|f| vec![f]).collect()
        };

        let label = request.operation.label();
        let kind = request.operation.kind().to_string();
        let mut ids = Vec::new();
        let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.shutdown {
            return Err(AppError::msg("The application is closing"));
        }
        let now = now_unix();
        for group in groups {
            let seq = TASK_SEQ.fetch_add(1, Ordering::Relaxed);
            let id = format!("task-{}-{}", now_unix() as u64 * 1000, seq);
            let title = match &request.title {
                Some(t) if !t.trim().is_empty() => t.trim().to_string(),
                _ => {
                    if group.len() == 1 {
                        group[0]
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| "Task".into())
                    } else {
                        format!("{} items", group.len())
                    }
                }
            };
            let bytes_in: u64 = group
                .iter()
                .filter(|p| p.is_file())
                .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
                .sum();
            let task = TaskItem {
                id: id.clone(),
                title,
                kind: kind.clone(),
                operation_label: label.clone(),
                inputs: group.iter().map(|p| p.to_string_lossy().to_string()).collect(),
                status: "queued".into(),
                progress: 0.0,
                message: "Waiting in queue".into(),
                error: None,
                outputs: Vec::new(),
                result_message: None,
                bytes_in,
                bytes_out: 0,
                created_at: now,
                started_at: None,
                finished_at: None,
                attempts: 1,
                can_retry: false,
            };
            state.payloads.insert(
                id.clone(),
                Payload {
                    operation: request.operation.clone(),
                    inputs: group,
                    output_dir: request.output_dir.clone(),
                    overwrite: request.overwrite,
                    cancel: CancelToken::new(),
                },
            );
            state.tasks.push(task);
            ids.push(id);
        }
        drop(state);
        self.pump();
        self.emit_update(true);
        Ok(ids)
    }

    /// Starts queued tasks while there is free capacity. Never runs more than the CPU mode allows.
    fn pump(&self) {
        let mut started_any = false;
        loop {
            let job = {
                let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
                if state.shutdown || state.paused {
                    break;
                }
                let desired = desired_concurrency(&self.inner.config.get());
                if state.running >= desired {
                    break;
                }
                let Some(idx) = state.tasks.iter().position(|t| t.status == "queued") else {
                    break;
                };
                let id = state.tasks[idx].id.clone();
                let Some(payload) = state.payloads.get(&id).cloned() else {
                    state.tasks[idx].status = "failed".into();
                    state.tasks[idx].error = Some("Internal error: task payload is missing".into());
                    state.tasks[idx].finished_at = Some(now_unix());
                    continue;
                };
                {
                    let task = &mut state.tasks[idx];
                    task.status = "running".into();
                    task.started_at = Some(now_unix());
                    task.progress = 0.0;
                    task.error = None;
                    task.message = "Starting…".into();
                }
                state.running += 1;
                (id, payload)
            };
            let (id, payload) = job;
            started_any = true;
            let queue = self.clone();
            let thread_id = id.clone();
            let spawn = std::thread::Builder::new()
                .name("filepool-worker".into())
                .spawn(move || run_task(queue, thread_id, payload));
            if let Err(e) = spawn {
                let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
                state.running = state.running.saturating_sub(1);
                if let Some(t) = state.tasks.iter_mut().find(|t| t.id == id) {
                    t.status = "failed".into();
                    t.error = Some(format!("Cannot start worker thread: {e}"));
                    t.finished_at = Some(now_unix());
                    t.can_retry = true;
                }
            }
        }
        if started_any {
            self.emit_update(true);
        }
    }

    pub fn pause(&self) {
        self.inner.state.lock().unwrap_or_else(|e| e.into_inner()).paused = true;
        self.emit_update(true);
    }

    pub fn resume(&self) {
        self.inner.state.lock().unwrap_or_else(|e| e.into_inner()).paused = false;
        self.pump();
        self.emit_update(true);
    }

    pub fn cancel_task(&self, id: &str) -> AppResult<()> {
        {
            let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            let Some(idx) = state.tasks.iter().position(|t| t.id == id) else {
                return Err(AppError::msg("Task not found"));
            };
            let status = state.tasks[idx].status.clone();
            match status.as_str() {
                "queued" => {
                    let t = &mut state.tasks[idx];
                    t.status = "cancelled".into();
                    t.message = "Cancelled before start".into();
                    t.finished_at = Some(now_unix());
                    t.can_retry = true;
                }
                "running" => {
                    if let Some(p) = state.payloads.get(id) {
                        p.cancel.cancel();
                    }
                    state.tasks[idx].message = "Cancelling…".into();
                }
                _ => return Err(AppError::msg("This task has already finished")),
            }
        }
        self.emit_update(true);
        Ok(())
    }

    pub fn cancel_all(&self) {
        {
            let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            for i in 0..state.tasks.len() {
                if state.tasks[i].status == "queued" {
                    state.tasks[i].status = "cancelled".into();
                    state.tasks[i].message = "Cancelled before start".into();
                    state.tasks[i].finished_at = Some(now_unix());
                    state.tasks[i].can_retry = true;
                } else if state.tasks[i].status == "running" {
                    if let Some(p) = state.payloads.get(&state.tasks[i].id) {
                        p.cancel.cancel();
                    }
                    state.tasks[i].message = "Cancelling…".into();
                }
            }
        }
        self.emit_update(true);
    }

    pub fn retry_task(&self, id: &str) -> AppResult<()> {
        {
            let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            let Some(idx) = state.tasks.iter().position(|t| t.id == id) else {
                return Err(AppError::msg("Task not found"));
            };
            let status = state.tasks[idx].status.clone();
            if status != "failed" && status != "cancelled" {
                return Err(AppError::msg("Only failed or cancelled tasks can be retried"));
            }
            let Some(payload) = state.payloads.get_mut(id) else {
                return Err(AppError::msg("This task can no longer be retried"));
            };
            payload.cancel = CancelToken::new();
            let t = &mut state.tasks[idx];
            t.status = "queued".into();
            t.progress = 0.0;
            t.message = "Waiting in queue".into();
            t.error = None;
            t.outputs.clear();
            t.result_message = None;
            t.bytes_out = 0;
            t.started_at = None;
            t.finished_at = None;
            t.attempts += 1;
            t.can_retry = false;
        }
        self.pump();
        self.emit_update(true);
        Ok(())
    }

    pub fn remove_task(&self, id: &str) -> AppResult<()> {
        {
            let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            let Some(idx) = state.tasks.iter().position(|t| t.id == id) else {
                return Err(AppError::msg("Task not found"));
            };
            let status = state.tasks[idx].status.as_str();
            if status == "running" {
                return Err(AppError::msg("Cancel the running task before removing it"));
            }
            if status == "queued" {
                return Err(AppError::msg("Cancel the queued task before removing it"));
            }
            state.tasks.remove(idx);
            state.payloads.remove(id);
        }
        self.emit_update(true);
        Ok(())
    }

    pub fn clear_finished(&self) {
        {
            let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            let keep: Vec<String> = state
                .tasks
                .iter()
                .filter(|t| t.status == "queued" || t.status == "running")
                .map(|t| t.id.clone())
                .collect();
            state.tasks.retain(|t| t.status == "queued" || t.status == "running");
            state.payloads.retain(|k, _| keep.contains(k));
        }
        self.emit_update(true);
    }

    /// Stops all work (used on app exit).
    pub fn shutdown(&self) {
        let mut state = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        state.shutdown = true;
        for p in state.payloads.values() {
            p.cancel.cancel();
        }
    }
}

fn run_task(queue: Queue, id: String, payload: Payload) {
    let settings = queue.inner.config.get();
    let cancel = payload.cancel.clone();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut progress_cb = |p: Progress| {
        {
            let mut state = queue.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(t) = state.tasks.iter_mut().find(|t| t.id == id) {
                if let Some(f) = p.fraction {
                    t.progress = f.clamp(0.0, 1.0);
                }
                if let Some(m) = p.message {
                    t.message = m;
                }
            }
        }
        if last_emit.elapsed() >= Duration::from_millis(100) {
            last_emit = Instant::now();
            queue.emit_update(true);
        }
    };
    let result = ops::execute(
        &payload.operation,
        &payload.inputs,
        payload.output_dir.as_deref(),
        payload.overwrite,
        &settings,
        &queue.inner.app_dir,
        &cancel,
        &mut progress_cb,
    );
    finish_task(&queue, &id, &payload, &settings, result);
    queue.pump();
    queue.emit_update(true);
}

fn finish_task(queue: &Queue, id: &str, payload: &Payload, settings: &Settings, result: AppResult<ops::OpOutcome>) {
    let finished_at = now_unix();
    let record: Option<HistoryRecord>;
    let mut recent_files: Vec<RecentFile> = Vec::new();
    {
        let mut state = queue.inner.state.lock().unwrap_or_else(|e| e.into_inner());
        state.running = state.running.saturating_sub(1);
        let Some(idx) = state.tasks.iter().position(|t| t.id == id) else {
            return;
        };
        let (status, error, outputs, result_message) = match &result {
            Ok(outcome) => ("done", None, outcome.outputs.clone(), outcome.message.clone()),
            Err(AppError::Cancelled) => ("cancelled", None, Vec::new(), Some("Cancelled by user".to_string())),
            Err(e) => ("failed", Some(e.to_string()), Vec::new(), None),
        };
        let bytes_out: u64 = outputs
            .iter()
            .filter(|p| p.is_file())
            .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
            .sum();
        let output_strings: Vec<String> = outputs.iter().map(|p| p.to_string_lossy().to_string()).collect();
        let task_snapshot = {
            let t = &mut state.tasks[idx];
            t.status = status.to_string();
            t.error = error.clone();
            t.outputs = output_strings.clone();
            t.result_message = result_message.clone();
            t.bytes_out = bytes_out;
            t.finished_at = Some(finished_at);
            if status == "done" {
                t.progress = 1.0;
                t.message = result_message.clone().unwrap_or_else(|| "Done".into());
            } else if status == "cancelled" {
                t.message = "Cancelled".into();
            } else {
                t.message = "Failed".into();
            }
            t.can_retry = status != "done";
            t.clone()
        };
        if status == "done" {
            state.payloads.remove(id);
        }
        record = Some(HistoryRecord {
            id: format!("h-{}-{}", id, (finished_at * 1000.0) as u64),
            title: task_snapshot.title.clone(),
            operation: task_snapshot.kind.clone(),
            label: task_snapshot.operation_label.clone(),
            inputs: task_snapshot.inputs.clone(),
            outputs: output_strings,
            status: status.to_string(),
            error,
            message: result_message,
            started_at: task_snapshot.started_at.unwrap_or(task_snapshot.created_at),
            finished_at,
            bytes_in: task_snapshot.bytes_in,
            bytes_out,
        });
    }
    if let Some(rec) = record {
        queue
            .inner
            .history
            .add(rec, settings.processing.keep_history, settings.processing.history_limit as usize);
    }
    if result.is_ok() && settings.general.remember_recent {
        for input in &payload.inputs {
            if input.is_file() {
                let ext = ext_of(input);
                recent_files.push(RecentFile {
                    path: input.to_string_lossy().to_string(),
                    name: input
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_default(),
                    size: fs::metadata(input).map(|m| m.len()).unwrap_or(0),
                    kind: kind_from_ext(&ext),
                    used_at: finished_at,
                });
            }
        }
        queue
            .inner
            .recent
            .add_many(recent_files, true, settings.general.recent_limit as usize);
    }
}

/// Used by the CLI to make a JobRequest-like title for archive jobs.
pub fn archive_job_title(paths: &[PathBuf]) -> String {
    if paths.len() == 1 {
        paths[0]
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "Archive".into())
    } else {
        format!("{} items", paths.len())
    }
}

pub fn path_exists(p: &Path) -> bool {
    p.exists()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{resolve_app_dir, ConfigManager};
    use crate::types::{ConvertParams, EnhanceParams};

    #[test]
    fn concurrency_modes_are_bounded() {
        let mut s = Settings::default();
        s.processing.cpu_mode = "low".into();
        assert_eq!(desired_concurrency(&s), 1);
        s.processing.cpu_mode = "custom".into();
        s.processing.custom_threads = 3;
        assert_eq!(desired_concurrency(&s), 3);
        s.processing.cpu_mode = "auto".into();
        let auto = desired_concurrency(&s);
        assert!((1..=4).contains(&auto));
        let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2);
        // The default mode never uses every core on machines with more than one core.
        if cores > 1 {
            assert!(auto < cores);
        }
    }

    #[test]
    fn queue_runs_and_tracks_history() {
        let dir = std::env::temp_dir().join(format!("filepool_queue_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let config = Arc::new(ConfigManager::load(&dir));
        let history = Arc::new(HistoryStore::load(&dir));
        let recent = Arc::new(RecentStore::load(&dir));
        let queue = Queue::new(dir.clone(), config.clone(), history.clone(), recent.clone());
        let input = dir.join("hello.txt");
        fs::write(&input, "hello queue").unwrap();
        let mut s = config.get();
        s.processing.keep_history = true;
        config.replace(s).unwrap();
        let ids = queue
            .enqueue(JobRequest {
                id: "j1".into(),
                operation: Operation::Convert(ConvertParams { target: "pdf".into() }),
                inputs: vec![input.clone()],
                output_dir: Some(dir.clone()),
                overwrite: false,
                title: None,
            })
            .unwrap();
        assert_eq!(ids.len(), 1);
        let start = Instant::now();
        loop {
            let snap = queue.snapshot();
            if snap[0].status == "done" || snap[0].status == "failed" {
                break;
            }
            if start.elapsed() > Duration::from_secs(20) {
                panic!("task did not finish in time: {:?}", snap[0].status);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let snap = queue.snapshot();
        assert_eq!(snap[0].status, "done", "error: {:?}", snap[0].error);
        assert_eq!(snap[0].outputs.len(), 1);
        assert!(Path::new(&snap[0].outputs[0]).exists());
        let hist = history.list();
        assert_eq!(hist.len(), 1);
        assert_eq!(hist[0].status, "done");
        assert!(recent.list(10).iter().any(|r| r.path.ends_with("hello.txt")));
        let _ = fs::remove_dir_all(&dir);
        let _ = resolve_app_dir();
    }

    #[test]
    fn queue_marks_failures_and_can_retry() {
        let dir = std::env::temp_dir().join(format!("filepool_queue_fail_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let config = Arc::new(ConfigManager::load(&dir));
        let history = Arc::new(HistoryStore::load(&dir));
        let recent = Arc::new(RecentStore::load(&dir));
        let queue = Queue::new(dir.clone(), config, history, recent);
        let input = dir.join("note.txt");
        fs::write(&input, "hello").unwrap();
        // Enhance quality on a text file must fail with a clear error, not fake success.
        let ids = queue
            .enqueue(JobRequest {
                id: "j2".into(),
                operation: Operation::Enhance(EnhanceParams { mode: "quality".into(), ..Default::default() }),
                inputs: vec![input],
                output_dir: Some(dir.clone()),
                overwrite: false,
                title: None,
            })
            .unwrap();
        let start = Instant::now();
        loop {
            let snap = queue.snapshot();
            if snap[0].status == "failed" {
                assert!(snap[0].error.as_ref().unwrap().contains("Quality enhancement"));
                assert!(snap[0].can_retry);
                break;
            }
            if start.elapsed() > Duration::from_secs(10) {
                panic!("task did not fail in time");
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        queue.retry_task(&ids[0]).unwrap();
        let start = Instant::now();
        loop {
            let snap = queue.snapshot();
            if snap[0].status == "failed" && snap[0].attempts == 2 {
                break;
            }
            if start.elapsed() > Duration::from_secs(10) {
                panic!("retry did not run");
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
