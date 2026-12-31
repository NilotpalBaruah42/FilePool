//! FilePool backend entry point: state, plugins, CLI handling and window setup.

mod archive;
mod capabilities;
mod commands;
mod config;
mod deps;
mod docs;
#[cfg(test)]
mod engine_tests;
mod error;
mod history;
mod image_ops;
mod libreoffice;
mod media;
mod ops;
mod queue;
mod types;
mod util;
mod windows_integration;

use config::{resolve_app_dir, ConfigManager};
use history::{HistoryStore, RecentStore};
use queue::Queue;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[derive(Serialize, Clone, Debug)]
pub struct CliAction {
    pub action: String,
    pub paths: Vec<String>,
}

pub struct AppCore {
    pub app_dir: PathBuf,
    pub config: Arc<ConfigManager>,
    pub history: Arc<HistoryStore>,
    pub recent: Arc<RecentStore>,
    pub queue: Queue,
    pub pending_cli: Mutex<Vec<CliAction>>,
    /// True for this session when FilePool was opened from the Explorer right-click menu.
    pub quick_mode: AtomicBool,
}

/// Applies a window layout at once: "advanced", normal "simple", or the small quick simple window.
pub fn apply_window_layout(app: &tauri::AppHandle, mode: &str, quick: bool) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let (w, h, min_w, min_h, maxable, center) = match mode {
        "advanced" => (1320.0, 860.0, 960.0, 620.0, true, false),
        _ if quick => (780.0, 720.0, 560.0, 520.0, false, true),
        _ => (1240.0, 820.0, 980.0, 640.0, true, false),
    };
    let _ = win.set_resizable(true);
    let _ = win.set_maximizable(maxable);
    let _ = win.unmaximize();
    let _ = win.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(min_w, min_h))));
    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(w, h)));
    if center {
        let _ = win.center();
    }
}

/// Parses FilePool command line arguments such as `--convert "C:\file.png"`.
/// Unknown flags are ignored. `--unregister-shell` is handled before the app starts.
pub fn parse_cli(args: &[String]) -> Vec<CliAction> {
    let mut actions: Vec<CliAction> = Vec::new();
    let mut current: Option<CliAction> = None;
    for raw in args.iter().skip(1) {
        let arg = raw.trim();
        if arg.is_empty() {
            continue;
        }
        let action = match arg {
            "--convert" => Some("convert"),
            "--optimize" => Some("optimize"),
            "--enhance" => Some("enhance"),
            "--archive-create" => Some("archive_create"),
            "--archive-extract" => Some("archive_extract"),
            "--test-archive" => Some("archive_test"),
            "--open" => Some("open"),
            _ => None,
        };
        if let Some(a) = action {
            if let Some(c) = current.take() {
                if !c.paths.is_empty() {
                    actions.push(c);
                }
            }
            current = Some(CliAction { action: a.to_string(), paths: Vec::new() });
            continue;
        }
        if arg.starts_with("--") || arg.starts_with('-') {
            continue;
        }
        if let Some(c) = current.as_mut() {
            c.paths.push(arg.to_string());
        } else {
            current = Some(CliAction { action: "open".into(), paths: vec![arg.to_string()] });
        }
    }
    if let Some(c) = current {
        if !c.paths.is_empty() {
            actions.push(c);
        }
    }
    actions
}

fn help_text() -> String {
    format!(
        concat!(
            "FilePool {}\n",
            "Offline Windows file utility for converting, optimizing, enhancing and archiving files.\n",
            "\n",
            "Usage:\n",
            "  filepool.exe [options] [file ...]\n",
            "  filepool.exe --convert <file> [file ...]\n",
            "  filepool.exe --optimize <file> [file ...]\n",
            "  filepool.exe --enhance <file> [file ...]\n",
            "  filepool.exe --archive-create <file> [file ...]\n",
            "  filepool.exe --archive-extract <archive> ...\n",
            "  filepool.exe --test-archive <archive> ...\n",
            "\n",
            "Options:\n",
            "  -h, --help          Show this help and exit\n",
            "  -V, --version       Show the version and exit\n",
            "  --diagnostics       Show detected tools and capabilities as JSON and exit\n",
            "  --unregister-shell  Remove FilePool entries from the Explorer menu and exit\n",
        ),
        env!("CARGO_PKG_VERSION")
    )
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--help" || a == "-h") {
        print!("{}", help_text());
        return;
    }
    if args.iter().any(|a| a == "--version" || a == "-V") {
        println!("FilePool {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.iter().any(|a| a == "--unregister-shell") {
        // Called by the uninstaller: remove only FilePool's Explorer entries and exit quietly.
        let _ = windows_integration::unregister();
        return;
    }
    if args.iter().any(|a| a == "--diagnostics") {
        // Prints where every external tool was found and what works. No window, no registry changes.
        let app_dir = resolve_app_dir();
        let settings = ConfigManager::load(&app_dir).get();
        let deps = deps::detect(&settings, &deps::DetectOptions::current());
        let caps = capabilities::build_with(&settings, &deps);
        let exe = std::env::current_exe().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
        let report = serde_json::json!({
            "app": "FilePool",
            "version": env!("CARGO_PKG_VERSION"),
            "exe": exe,
            "data_dir": app_dir.to_string_lossy(),
            "dependencies": deps.report(),
            "capabilities": caps,
        });
        println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
        return;
    }

    let app_dir = resolve_app_dir();
    let _ = std::fs::create_dir_all(&app_dir);
    let config = Arc::new(ConfigManager::load(&app_dir));
    let history = Arc::new(HistoryStore::load(&app_dir));
    let recent = Arc::new(RecentStore::load(&app_dir));
    let queue = Queue::new(app_dir.clone(), config.clone(), history.clone(), recent.clone());
    let core = Arc::new(AppCore {
        app_dir: app_dir.clone(),
        config: config.clone(),
        history,
        recent,
        queue,
        pending_cli: Mutex::new(parse_cli(&args)),
        quick_mode: AtomicBool::new(false),
    });

    commands::cleanup_temp_on_start(&core);

    // Register Explorer verbs at start when the setting is on. This keeps the path current
    // (also for the portable build that the user may move).
    {
        let settings = config.get();
        if settings.windows.enabled {
            if let Ok(exe) = std::env::current_exe() {
                let _ = windows_integration::register(&settings.windows, &exe);
            }
        }
    }

    let core_for_setup = core.clone();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let actions = parse_cli(&argv);
            let from_explorer = !actions.is_empty();
            if let Some(core) = app.try_state::<Arc<AppCore>>() {
                core.quick_mode.store(from_explorer, Ordering::Relaxed);
                if from_explorer {
                    {
                        let mut pending = core.pending_cli.lock().unwrap_or_else(|e| e.into_inner());
                        pending.extend(actions);
                    }
                    let _ = app.emit("cli://action", ());
                    // The simple screen takes over in the same window.
                    let _ = app.emit("window://quick", ());
                } else {
                    let _ = app.emit("window://normal", ());
                }
            }
            apply_window_layout(app, "simple", from_explorer);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(core.clone())
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::reset_settings,
            commands::export_settings,
            commands::import_settings,
            commands::get_capabilities,
            commands::get_engine_info,
            commands::get_app_info,
            commands::inspect_paths,
            commands::read_text_file,
            commands::write_text_file,
            commands::read_image_data_url,
            commands::open_in_explorer,
            commands::open_url,
            commands::set_window_mode,
            commands::enqueue_jobs,
            commands::get_queue,
            commands::pause_queue,
            commands::resume_queue,
            commands::cancel_task,
            commands::cancel_all_tasks,
            commands::retry_task,
            commands::remove_task,
            commands::clear_finished_tasks,
            commands::get_history,
            commands::clear_history,
            commands::remove_history,
            commands::export_history,
            commands::get_recent,
            commands::clear_recent,
            commands::list_archive,
            commands::windows_shell_status,
            commands::windows_shell_register,
            commands::windows_shell_unregister,
            commands::clear_temp,
            commands::take_cli_actions,
        ])
        .setup(move |app| {
            let core = app.state::<Arc<AppCore>>();
            let handle = app.handle().clone();
            let emit_handle = handle.clone();
            core.queue.set_emitter(move || {
                let _ = emit_handle.emit("queue://update", ());
                let _ = emit_handle.emit("history://update", ());
            });

            let settings = core_for_setup.config.get();
            let quick_start = core.pending_cli.lock().map(|p| !p.is_empty()).unwrap_or(false);
            core.quick_mode.store(quick_start, Ordering::Relaxed);
            if let Some(win) = app.get_webview_window("main") {
                if quick_start {
                    // Opened from the Explorer context menu: small window, maximize disabled.
                    apply_window_layout(&handle, "simple", true);
                } else {
                    let ws = &settings.window;
                    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(ws.width as f64, ws.height as f64)));
                    if let (Some(x), Some(y)) = (ws.x, ws.y) {
                        let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x as f64, y as f64)));
                    }
                    if ws.maximized {
                        let _ = win.maximize();
                    }
                }
                let event_handle = app.handle().clone();
                win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { .. } = event {
                        let core = event_handle.state::<Arc<AppCore>>();
                        // The quick right-click window is small on purpose; do not store its size as the normal one.
                        if !core.quick_mode.load(Ordering::Relaxed) {
                            if let Some(w) = event_handle.get_webview_window("main") {
                                let maximized = w.is_maximized().unwrap_or(false);
                                let size = w.inner_size().ok();
                                let scale = w.scale_factor().unwrap_or(1.0);
                                let pos = w.outer_position().ok();
                                let _ = core.config.modify(|s| {
                                    if let Some(sz) = size {
                                        if !maximized {
                                            s.window.width = (sz.width as f64 / scale).round().clamp(800.0, 10000.0) as u32;
                                            s.window.height = (sz.height as f64 / scale).round().clamp(560.0, 10000.0) as u32;
                                        }
                                    }
                                    if let Some(p) = pos {
                                        if !maximized {
                                            s.window.x = Some((p.x as f64 / scale).round() as i32);
                                            s.window.y = Some((p.y as f64 / scale).round() as i32);
                                        }
                                    }
                                    s.window.maximized = maximized;
                                });
                            }
                        }
                        core.queue.shutdown();
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FilePool");
}
