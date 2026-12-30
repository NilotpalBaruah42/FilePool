//! Tauri commands. These are the only backend functions the frontend can call.
//! Every input is validated here or in the module that does the work.

use crate::archive::{self, ArchiveInfo};
use crate::capabilities::{self, Capabilities, EngineInfo};
use crate::config::{resolve_temp_dir, Settings};
use crate::deps;
use crate::error::{AppError, AppResult};
use crate::history::HistoryRecord;
use crate::queue::{Queue, TaskItem};
use crate::types::{FileEntry, JobRequest, RecentFile};
use crate::windows_integration::{self, ShellStatus};
use crate::AppCore;
use base64::Engine as _;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::SystemTime;
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_TEXT_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_IMAGE_FILE_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Serialize, Clone, Debug)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub app_dir: String,
    pub config_path: String,
    pub temp_dir: String,
    pub portable: bool,
    pub history_path: String,
    pub recent_path: String,
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_settings(state: State<'_, Arc<AppCore>>) -> Settings {
    state.config.get()
}

fn apply_shell_after_change(_core: &AppCore, settings: &Settings, unregister: bool) {
    if unregister || !settings.windows.enabled {
        let _ = windows_integration::unregister();
    } else if let Ok(exe) = std::env::current_exe() {
        let _ = windows_integration::register(&settings.windows, &exe);
    }
}

#[tauri::command]
pub fn save_settings(state: State<'_, Arc<AppCore>>, settings: Settings) -> AppResult<Settings> {
    let before = state.config.get();
    let saved = state.config.replace(settings)?;
    // Engine paths may have changed: drop cached tool detection.
    deps::clear_cache();
    if before.windows != saved.windows {
        apply_shell_after_change(&state, &saved, false);
    }
    Ok(saved)
}

#[tauri::command]
pub fn reset_settings(state: State<'_, Arc<AppCore>>) -> AppResult<Settings> {
    let saved = state.config.replace(Settings::default())?;
    deps::clear_cache();
    apply_shell_after_change(&state, &saved, false);
    Ok(saved)
}

#[tauri::command]
pub fn export_settings(state: State<'_, Arc<AppCore>>, path: String) -> AppResult<()> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err(AppError::msg("No export file was chosen"));
    }
    state.config.export_to(&p)
}

#[tauri::command]
pub fn import_settings(state: State<'_, Arc<AppCore>>, path: String) -> AppResult<Settings> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err(AppError::msg("No settings file was chosen"));
    }
    let saved = state.config.import_from(&p)?;
    deps::clear_cache();
    apply_shell_after_change(&state, &saved, false);
    Ok(saved)
}

// ---------------------------------------------------------------------------
// Capabilities / engines / app info
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_capabilities(state: State<'_, Arc<AppCore>>) -> Capabilities {
    capabilities::build(&state.config.get())
}

#[tauri::command]
pub fn get_engine_info(state: State<'_, Arc<AppCore>>) -> EngineInfo {
    capabilities::engine_info(&state.config.get())
}

#[tauri::command]
pub fn get_app_info(state: State<'_, Arc<AppCore>>) -> AppInfo {
    let settings = state.config.get();
    let temp = resolve_temp_dir(&state.app_dir, &settings);
    let portable = state.app_dir.file_name().map(|n| n.to_string_lossy() == "data").unwrap_or(false)
        && std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|p| p.join("portable.txt").exists()))
            .unwrap_or(false);
    AppInfo {
        name: "FilePool".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        app_dir: state.app_dir.to_string_lossy().to_string(),
        config_path: state.config.path().to_string_lossy().to_string(),
        temp_dir: temp.to_string_lossy().to_string(),
        portable,
        history_path: state.app_dir.join("history.json").to_string_lossy().to_string(),
        recent_path: state.app_dir.join("recent.json").to_string_lossy().to_string(),
    }
}

// ---------------------------------------------------------------------------
// Files and small text/theme helpers
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn inspect_paths(paths: Vec<String>) -> Vec<FileEntry> {
    let mut out = Vec::new();
    for raw in paths.into_iter().take(5000) {
        let p = PathBuf::from(&raw);
        if p.as_os_str().is_empty() {
            continue;
        }
        let entry = FileEntry::from_path(&p);
        if entry.exists {
            out.push(entry);
        }
    }
    out
}

fn base64_data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Reads a small text file for theme import. Limited to 2 MB.
#[tauri::command]
pub fn read_text_file(path: String) -> AppResult<String> {
    let p = PathBuf::from(path.trim());
    let meta = fs::metadata(&p).map_err(|e| AppError::msg(format!("Cannot open file: {e}")))?;
    if !meta.is_file() {
        return Err(AppError::msg("This is not a file"));
    }
    if meta.len() > MAX_TEXT_FILE_BYTES {
        return Err(AppError::msg("This file is too large (maximum 2 MB)"));
    }
    fs::read_to_string(&p).map_err(|e| AppError::msg(format!("Cannot read file: {e}")))
}

/// Writes a small text file for theme export. Limited to 2 MB.
#[tauri::command]
pub fn write_text_file(path: String, content: String) -> AppResult<()> {
    if content.len() as u64 > MAX_TEXT_FILE_BYTES {
        return Err(AppError::msg("The content is too large (maximum 2 MB)"));
    }
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err(AppError::msg("No file was chosen"));
    }
    if let Some(parent) = p.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    fs::write(&p, content).map_err(|e| AppError::msg(format!("Cannot write file: {e}")))?;
    Ok(())
}

/// Reads a background image and returns it as a data URL. Limited to 16 MB.
#[tauri::command]
pub fn read_image_data_url(path: String) -> AppResult<String> {
    let p = PathBuf::from(path.trim());
    let meta = fs::metadata(&p).map_err(|e| AppError::msg(format!("Cannot open image: {e}")))?;
    if !meta.is_file() {
        return Err(AppError::msg("This is not a file"));
    }
    if meta.len() > MAX_IMAGE_FILE_BYTES {
        return Err(AppError::msg("This image is too large (maximum 16 MB)"));
    }
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => return Err(AppError::msg("Use a PNG, JPG, WebP, GIF or BMP image for the background")),
    };
    let bytes = fs::read(&p).map_err(|e| AppError::msg(format!("Cannot read image: {e}")))?;
    Ok(base64_data_url(mime, &bytes))
}

#[tauri::command]
pub fn open_in_explorer(path: String, reveal: bool) -> AppResult<()> {
    let p = PathBuf::from(path.trim());
    if !p.exists() {
        return Err(AppError::msg("The path no longer exists"));
    }
    if reveal {
        #[cfg(windows)]
        {
            let target = p.canonicalize().unwrap_or(p);
            let arg = format!("/select,{}", target.display());
            std::process::Command::new("explorer")
                .arg(arg)
                .spawn()
                .map_err(|e| AppError::msg(format!("Cannot open Explorer: {e}")))?;
            return Ok(());
        }
        #[cfg(not(windows))]
        {
            return Err(AppError::msg("Reveal in Explorer is only available on Windows"));
        }
    }
    tauri_plugin_opener::open_path(&p, None::<&str>).map_err(|e| AppError::msg(format!("Cannot open the path: {e}")))
}

/// Opens a download page for a missing dependency in the default browser.
/// Only the official tool pages are allowed.
#[tauri::command]
pub fn open_url(url: String) -> AppResult<()> {
    let url = url.trim().to_string();
    let allowed = [
        "https://www.libreoffice.org/",
        "https://download.documentfoundation.org/",
        "https://ffmpeg.org/",
        "https://www.7-zip.org/",
        "https://www.gyan.dev/",
    ];
    if !allowed.iter().any(|p| url.starts_with(p)) {
        return Err(AppError::msg("This link is not an official dependency download page."));
    }
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| AppError::msg(format!("Cannot open the link: {e}")))
}

/// Switches the single main window between the simple screen and Advanced with a short resize animation.
#[tauri::command]
pub async fn set_window_mode(state: State<'_, Arc<AppCore>>, app: AppHandle, mode: String) -> AppResult<()> {
    let target = if mode == "advanced" { "advanced" } else { "simple" };
    let quick = state.quick_mode.load(Ordering::Relaxed);
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    let (to_w, to_h, min_w, min_h, maxable, center) = match target {
        "advanced" => (1320.0, 860.0, 960.0, 620.0, true, false),
        _ if quick => (780.0, 720.0, 560.0, 520.0, false, true),
        _ => (1240.0, 820.0, 980.0, 640.0, true, false),
    };
    let _ = win.set_resizable(true);
    let _ = win.set_maximizable(maxable);
    let _ = win.unmaximize();
    let _ = win.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(min_w, min_h))));
    let scale = win.scale_factor().unwrap_or(1.0);
    let from = win.inner_size().ok();
    let from_w = from.map(|s| s.width as f64 / scale).unwrap_or(to_w);
    let from_h = from.map(|s| s.height as f64 / scale).unwrap_or(to_h);
    std::thread::spawn(move || {
        let steps = 12.0;
        for i in 1..=12 {
            let t = f64::from(i) / steps;
            let e = 1.0 - (1.0 - t).powi(3);
            let w = from_w + (to_w - from_w) * e;
            let h = from_h + (to_h - from_h) * e;
            let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(w, h)));
            if i < 12 {
                std::thread::sleep(std::time::Duration::from_millis(14));
            }
        }
        if center {
            let _ = win.center();
        }
    });
    Ok(())
}

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn enqueue_jobs(state: State<'_, Arc<AppCore>>, request: JobRequest) -> AppResult<Vec<String>> {
    state.queue.enqueue(request)
}

#[tauri::command]
pub fn get_queue(state: State<'_, Arc<AppCore>>) -> Vec<TaskItem> {
    state.queue.snapshot()
}

#[tauri::command]
pub fn pause_queue(state: State<'_, Arc<AppCore>>) {
    state.queue.pause();
}

#[tauri::command]
pub fn resume_queue(state: State<'_, Arc<AppCore>>) {
    state.queue.resume();
}

#[tauri::command]
pub fn cancel_task(state: State<'_, Arc<AppCore>>, id: String) -> AppResult<()> {
    state.queue.cancel_task(&id)
}

#[tauri::command]
pub fn cancel_all_tasks(state: State<'_, Arc<AppCore>>) {
    state.queue.cancel_all();
}

#[tauri::command]
pub fn retry_task(state: State<'_, Arc<AppCore>>, id: String) -> AppResult<()> {
    state.queue.retry_task(&id)
}

#[tauri::command]
pub fn remove_task(state: State<'_, Arc<AppCore>>, id: String) -> AppResult<()> {
    state.queue.remove_task(&id)
}

#[tauri::command]
pub fn clear_finished_tasks(state: State<'_, Arc<AppCore>>) {
    state.queue.clear_finished();
}

// ---------------------------------------------------------------------------
// History and recent files
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_history(state: State<'_, Arc<AppCore>>) -> Vec<HistoryRecord> {
    state.history.list()
}

#[tauri::command]
pub fn clear_history(state: State<'_, Arc<AppCore>>, app: AppHandle) {
    state.history.clear();
    let _ = app.emit("history://update", ());
}

#[tauri::command]
pub fn remove_history(state: State<'_, Arc<AppCore>>, app: AppHandle, id: String) -> AppResult<()> {
    if !state.history.remove(&id) {
        return Err(AppError::msg("History entry not found"));
    }
    let _ = app.emit("history://update", ());
    Ok(())
}

#[tauri::command]
pub fn export_history(state: State<'_, Arc<AppCore>>, path: String) -> AppResult<()> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err(AppError::msg("No export file was chosen"));
    }
    state.history.export_csv(&p)
}

#[tauri::command]
pub fn get_recent(state: State<'_, Arc<AppCore>>) -> Vec<RecentFile> {
    let limit = state.config.get().general.recent_limit as usize;
    state.recent.list(limit)
}

#[tauri::command]
pub fn clear_recent(state: State<'_, Arc<AppCore>>) {
    state.recent.clear();
}

// ---------------------------------------------------------------------------
// Archive listing
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_archive(path: String, password: Option<String>) -> AppResult<ArchiveInfo> {
    let p = PathBuf::from(path.trim());
    archive::list(&p, password.as_deref())
}

// ---------------------------------------------------------------------------
// Windows integration
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn windows_shell_status() -> ShellStatus {
    windows_integration::status()
}

#[tauri::command]
pub fn windows_shell_register(state: State<'_, Arc<AppCore>>) -> AppResult<ShellStatus> {
    let exe = std::env::current_exe().map_err(|e| AppError::msg(format!("Cannot find the FilePool program: {e}")))?;
    let saved = state.config.modify(|s| s.windows.enabled = true)?;
    windows_integration::register(&saved.windows, &exe)?;
    Ok(windows_integration::status())
}

#[tauri::command]
pub fn windows_shell_unregister(state: State<'_, Arc<AppCore>>) -> AppResult<ShellStatus> {
    let _ = state.config.modify(|s| s.windows.enabled = false)?;
    windows_integration::unregister()?;
    Ok(windows_integration::status())
}

// ---------------------------------------------------------------------------
// Temp cleanup and CLI actions
// ---------------------------------------------------------------------------

fn remove_temp_entries(dir: &Path) -> u64 {
    let mut freed = 0u64;
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            let inner = dir_size(&p);
            if fs::remove_dir_all(&p).is_ok() {
                freed += inner;
            }
        } else if fs::remove_file(&p).is_ok() {
            freed += meta.len();
        }
    }
    freed
}

fn dir_size(dir: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if let Ok(meta) = fs::symlink_metadata(&p) {
                if meta.file_type().is_symlink() {
                    continue;
                }
                if meta.is_dir() {
                    total = total.saturating_add(dir_size(&p));
                } else {
                    total = total.saturating_add(meta.len());
                }
            }
        }
    }
    total
}

#[tauri::command]
pub fn clear_temp(state: State<'_, Arc<AppCore>>) -> AppResult<u64> {
    let settings = state.config.get();
    let temp = resolve_temp_dir(&state.app_dir, &settings);
    if !temp.exists() {
        return Ok(0);
    }
    let freed = remove_temp_entries(&temp);
    let _ = SystemTime::now();
    Ok(freed)
}

#[tauri::command]
pub fn take_cli_actions(state: State<'_, Arc<AppCore>>) -> Vec<crate::CliAction> {
    let mut pending = state.pending_cli.lock().unwrap_or_else(|e| e.into_inner());
    std::mem::take(&mut *pending)
}

/// Used at startup: removes temp files older than the privacy rule asks for (all, on start).
pub fn cleanup_temp_on_start(core: &AppCore) {
    let settings = core.config.get();
    if !settings.privacy.cleanup_temp_on_start {
        return;
    }
    let temp = resolve_temp_dir(&core.app_dir, &settings);
    if temp.exists() {
        remove_temp_entries(&temp);
    }
}

/// Used by the queue when a task finishes and the privacy rule says to clear temp files.
pub fn cleanup_temp_after_task(core: &AppCore) {
    let settings = core.config.get();
    if !settings.privacy.clear_temp_after_task {
        return;
    }
    let temp = resolve_temp_dir(&core.app_dir, &settings);
    if temp.exists() {
        remove_temp_entries(&temp);
    }
}

pub fn _keep_queue_type(_q: &Queue) {}
