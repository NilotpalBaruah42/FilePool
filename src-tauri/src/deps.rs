//! Central dependency manager.
//!
//! Every external tool (FFmpeg, FFprobe, LibreOffice, 7-Zip) is located, versioned and
//! checked for functionality in this one module. Conversion modules ask for a resolved
//! tool; they never search for executables themselves.
//!
//! Resolution order for each tool:
//!   1. explicit path from Settings (when it exists)
//!   2. environment override (FILEPOOL_FFMPEG / FILEPOOL_FFPROBE / FILEPOOL_SOFFICE / FILEPOOL_7Z)
//!   3. bundled tools next to the executable (`tools/`, `resources/tools/`, `bin/`) and the
//!      source-tree `resources/tools` folder (development builds)
//!   4. `PATH`
//!   5. standard Windows install folders (LibreOffice, 7-Zip) and the Windows registry
//!      (LibreOffice registered install folder / App Paths), so a custom install drive works too
//!
//! Microsoft Office (Word, Excel, PowerPoint) is detected as an alternative office suite.
//! FilePool cannot drive it, so it is only reported: when LibreOffice is missing the user is
//! told what was found and how to install LibreOffice.
//!
//! A candidate counts as found only when it exists and answers a functional probe.

use crate::config::Settings;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Hides the console window of a child process on Windows.
pub fn hide_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

/// Kills a child process and all of its children (LibreOffice starts a second process).
pub fn kill_process_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let pid = child.id().to_string();
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid, "/T", "/F"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        hide_window(&mut cmd);
        let _ = cmd.status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Runs a short probe command with a timeout. Returns (success, combined stdout+stderr).
pub fn run_capture(exe: &Path, args: &[&str], timeout: Duration) -> Result<(bool, String), String> {
    let mut cmd = Command::new(exe);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hide_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("cannot start {}: {e}", exe.display()))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let t_out = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = stdout {
            use std::io::Read;
            let _ = s.read_to_end(&mut buf);
        }
        String::from_utf8_lossy(&buf).to_string()
    });
    let t_err = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = stderr {
            use std::io::Read;
            let _ = s.read_to_end(&mut buf);
        }
        String::from_utf8_lossy(&buf).to_string()
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) => {
                if start.elapsed() > timeout {
                    kill_process_tree(&mut child);
                    break None;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => {
                kill_process_tree(&mut child);
                break None;
            }
        }
    };
    let out = t_out.join().unwrap_or_default();
    let err = t_err.join().unwrap_or_default();
    match status {
        Some(st) => Ok((st.success(), format!("{out}\n{err}"))),
        None => Err(format!("{} did not answer within {} s", exe.display(), timeout.as_secs())),
    }
}

// ---------------------------------------------------------------------------
// Resolved tools
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct FfmpegTool {
    pub exe: PathBuf,
    pub ffprobe: Option<PathBuf>,
    pub source: String,
    pub version: Option<String>,
}

#[derive(Clone, Debug)]
pub struct LibreOfficeTool {
    /// Path shown to the user (usually soffice.exe).
    pub exe: PathBuf,
    /// Executable actually started (soffice.com on Windows when present, for clean exit codes).
    pub runner: PathBuf,
    pub source: String,
    pub version: Option<String>,
}

#[derive(Clone, Debug)]
pub struct SevenZipTool {
    pub exe: PathBuf,
    pub source: String,
    pub version: Option<String>,
}

/// One row of the dependency report (sent to the UI and printed by --diagnostics).
#[derive(Serialize, Clone, Debug)]
pub struct DependencyInfo {
    pub id: String,
    pub name: String,
    pub found: bool,
    pub functional: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// bundled | configured | environment | path | system
    pub source: Option<String>,
    pub detail: String,
    pub needed_for: String,
    pub install_hint: String,
    pub download_url: String,
}

#[derive(Clone, Debug)]
pub struct Dependencies {
    pub ffmpeg: Option<FfmpegTool>,
    pub libreoffice: Option<LibreOfficeTool>,
    pub sevenzip: Option<SevenZipTool>,
    /// Microsoft Office apps found (e.g. "Word"). Not used for conversion; only reported.
    pub ms_office: Vec<String>,
    pub report: Vec<DependencyInfo>,
}

/// Options that control where detection looks. Tests use this to simulate a machine
/// without bundled tools or system installs.
#[derive(Clone, Debug, Default)]
pub struct DetectOptions {
    pub exe_dir: Option<PathBuf>,
    pub skip_bundled: bool,
    pub skip_env: bool,
    pub skip_path: bool,
    pub skip_system_dirs: bool,
}

impl DetectOptions {
    pub fn current() -> Self {
        DetectOptions {
            exe_dir: std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())),
            ..Default::default()
        }
    }

    /// Nothing is detected: no bundled tools, no environment, no PATH, no system folders.
    pub fn none() -> Self {
        DetectOptions {
            exe_dir: None,
            skip_bundled: true,
            skip_env: true,
            skip_path: true,
            skip_system_dirs: true,
        }
    }
}

pub const FFMPEG_ENV: &str = "FILEPOOL_FFMPEG";
pub const FFPROBE_ENV: &str = "FILEPOOL_FFPROBE";
pub const SOFFICE_ENV: &str = "FILEPOOL_SOFFICE";
pub const SEVENZIP_ENV: &str = "FILEPOOL_7Z";

pub const LIBREOFFICE_URL: &str = "https://www.libreoffice.org/download/download-libreoffice/";
pub const FFMPEG_URL: &str = "https://ffmpeg.org/download.html";
pub const SEVENZIP_URL: &str = "https://www.7-zip.org/download.html";

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Candidate folders for bundled tools, in priority order.
fn bundled_dirs(opts: &DetectOptions) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(dir) = &opts.exe_dir {
        dirs.push(dir.join("tools"));
        dirs.push(dir.join("resources").join("tools"));
        dirs.push(dir.join("bin"));
        dirs.push(dir.join("resources").join("bin"));
        // Installed layout where the exe sits in a bin folder next to resources.
        if let Some(parent) = dir.parent() {
            dirs.push(parent.join("tools"));
            dirs.push(parent.join("resources").join("tools"));
        }
    }
    // Development builds only: the source tree tools folder. Release builds must use the
    // tools next to the executable (installed or portable), never a path from the build machine.
    #[cfg(debug_assertions)]
    {
        dirs.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("tools"));
    }
    dirs
}

fn path_dirs() -> Vec<PathBuf> {
    match std::env::var_os("PATH") {
        Some(v) => std::env::split_paths(&v).collect(),
        None => Vec::new(),
    }
}

fn standard_dirs(relative: &str) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        if let Ok(pf) = std::env::var("ProgramFiles") {
            dirs.push(PathBuf::from(&pf).join(relative));
        } else {
            dirs.push(PathBuf::from(r"C:\Program Files").join(relative));
        }
        if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
            dirs.push(PathBuf::from(&pf86).join(relative));
        } else {
            dirs.push(PathBuf::from(r"C:\Program Files (x86)").join(relative));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local).join("Programs").join(relative));
        }
    }
    #[cfg(not(windows))]
    {
        let _ = relative;
    }
    dirs
}

/// Reads the default value of a registry key under HKLM and HKCU.
#[cfg(windows)]
fn default_value(key: &str) -> Option<String> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER].iter().find_map(|root| {
        let k = RegKey::predef(*root).open_subkey(key).ok()?;
        let val = k.get_value::<String, _>("").ok()?;
        let val = val.trim().trim_matches('"').to_string();
        (!val.is_empty()).then_some(val)
    })
}

/// LibreOffice folders recorded in the Windows registry: the UNO InstallPath folder and the
/// `App Paths\soffice.exe` entry. They exist for installed copies on a custom drive too.
#[cfg(windows)]
fn registry_libreoffice_dirs() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if let Some(dir) = default_value("SOFTWARE\\LibreOffice\\UNO\\InstallPath") {
        out.push(PathBuf::from(dir));
    }
    if let Some(exe) = default_value("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\soffice.exe") {
        if let Some(dir) = Path::new(&exe).parent() {
            out.push(dir.to_path_buf());
        }
    }
    out
}

#[cfg(not(windows))]
fn registry_libreoffice_dirs() -> Vec<PathBuf> {
    Vec::new()
}

/// Microsoft Office app names from `App Paths` (detection only; FilePool does not automate
/// Microsoft Office).
#[cfg(windows)]
fn detect_ms_office() -> Vec<String> {
    [("winword.exe", "Word"), ("excel.exe", "Excel"), ("powerpnt.exe", "PowerPoint")]
        .iter()
        .filter(|(exe, _)| {
            default_value(&format!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{exe}"))
                .is_some_and(|p| Path::new(&p).is_file())
        })
        .map(|(_, label)| label.to_string())
        .collect()
}

#[cfg(not(windows))]
fn detect_ms_office() -> Vec<String> {
    Vec::new()
}

/// All LibreOffice program folders, including versioned folders like "LibreOffice 7" and the
/// folders recorded by the installer in the Windows registry.
fn libreoffice_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    for d in registry_libreoffice_dirs() {
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    let mut roots: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        if let Ok(pf) = std::env::var("ProgramFiles") {
            roots.push(PathBuf::from(pf));
        }
        if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
            roots.push(PathBuf::from(pf86));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            roots.push(PathBuf::from(local).join("Programs"));
        }
    }
    for root in &roots {
        dirs.push(root.join("LibreOffice").join("program"));
        if let Ok(entries) = std::fs::read_dir(root) {
            let mut names: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .map(|n| n.to_string_lossy().to_lowercase().starts_with("libreoffice"))
                        .unwrap_or(false)
                })
                .collect();
            names.sort();
            for p in names {
                dirs.push(p.join("program"));
            }
        }
    }
    dirs
}

fn base_detect_key(settings: &Settings, opts: &DetectOptions) -> String {
    format!(
        "{}|{}|{}|{:?}|{}{}{}{}",
        settings.engines.ffmpeg_path,
        settings.engines.soffice_path,
        settings.engines.sevenzip_path,
        opts.exe_dir,
        opts.skip_bundled as u8,
        opts.skip_env as u8,
        opts.skip_path as u8,
        opts.skip_system_dirs as u8
    )
}

static CACHE: OnceLock<Mutex<HashMap<String, Arc<Dependencies>>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, Arc<Dependencies>>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Drops cached detection results (called when engine settings are saved).
pub fn clear_cache() {
    if let Ok(mut c) = cache().lock() {
        c.clear();
    }
}

/// Resolves all dependencies for the given settings (cached).
pub fn resolve(settings: &Settings) -> Arc<Dependencies> {
    resolve_with(settings, &DetectOptions::current())
}

pub fn resolve_with(settings: &Settings, opts: &DetectOptions) -> Arc<Dependencies> {
    let key = base_detect_key(settings, opts);
    if opts.skip_env {
        // Test-style detection is never cached.
        return Arc::new(detect(settings, opts));
    }
    if let Ok(c) = cache().lock() {
        if let Some(d) = c.get(&key) {
            return Arc::clone(d);
        }
    }
    let fresh = Arc::new(detect(settings, opts));
    if let Ok(mut c) = cache().lock() {
        c.insert(key, Arc::clone(&fresh));
    }
    fresh
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

struct Candidate {
    path: PathBuf,
    source: &'static str,
}

fn collect_candidates(
    configured: &str,
    env_var: &str,
    file_names: &[String],
    opts: &DetectOptions,
    extra_dirs: &[PathBuf],
) -> (Vec<Candidate>, Vec<String>) {
    let mut list: Vec<Candidate> = Vec::new();
    let mut notes: Vec<String> = Vec::new();
    let configured = configured.trim();
    if !configured.is_empty() {
        let p = PathBuf::from(configured);
        if p.is_file() {
            list.push(Candidate { path: p, source: "configured" });
        } else {
            notes.push(format!("The configured path was not found: {configured}"));
        }
    }
    if !opts.skip_env {
        if let Ok(val) = std::env::var(env_var) {
            let val = val.trim();
            if !val.is_empty() {
                let p = PathBuf::from(val);
                if p.is_file() {
                    list.push(Candidate { path: p, source: "environment" });
                } else {
                    notes.push(format!("{env_var} points to a file that does not exist: {val}"));
                }
            }
        }
    }
    if !opts.skip_bundled {
        for dir in bundled_dirs(opts) {
            for name in file_names {
                let p = dir.join(name);
                if p.is_file() {
                    list.push(Candidate { path: p, source: "bundled" });
                }
            }
        }
    }
    if !opts.skip_path {
        for dir in path_dirs() {
            for name in file_names {
                let p = dir.join(name);
                if p.is_file() {
                    list.push(Candidate { path: p, source: "path" });
                }
            }
        }
    }
    if !opts.skip_system_dirs {
        for dir in extra_dirs {
            for name in file_names {
                let p = dir.join(name);
                if p.is_file() {
                    list.push(Candidate { path: p, source: "system" });
                }
            }
        }
    }
    (list, notes)
}

fn detect_ffmpeg(settings: &Settings, opts: &DetectOptions) -> (Option<FfmpegTool>, DependencyInfo) {
    let names = vec![exe_name("ffmpeg")];
    let (cands, mut notes) = collect_candidates(&settings.engines.ffmpeg_path, FFMPEG_ENV, &names, opts, &[]);
    let mut found: Option<FfmpegTool> = None;
    for c in cands {
        match run_capture(&c.path, &["-version"], Duration::from_secs(15)) {
            Ok((true, text)) if text.contains("ffmpeg version") => {
                let version = text.lines().next().map(|l| l.trim().to_string());
                found = Some(FfmpegTool { exe: c.path, ffprobe: None, source: c.source.to_string(), version });
                break;
            }
            Ok((_, _)) => notes.push(format!("{} did not answer as FFmpeg", c.path.display())),
            Err(e) => notes.push(e),
        }
    }
    let info = match &found {
        Some(f) => DependencyInfo {
            id: "ffmpeg".into(),
            name: "FFmpeg".into(),
            found: true,
            functional: true,
            path: Some(f.exe.to_string_lossy().to_string()),
            version: f.version.clone(),
            source: Some(f.source.clone()),
            detail: if notes.is_empty() { format!("Ready ({}).", source_label(&f.source)) } else { format!("Ready ({}). {}", source_label(&f.source), notes.join(" ")) },
            needed_for: "Audio and video conversion, optimization, enhancement and size target.".into(),
            install_hint: FFMPEG_INSTALL.into(),
            download_url: FFMPEG_URL.into(),
        },
        None => {
            notes.push("FFmpeg was not found.".into());
            DependencyInfo {
                id: "ffmpeg".into(),
                name: "FFmpeg".into(),
                found: false,
                functional: false,
                path: None,
                version: None,
                source: None,
                detail: notes.join(" "),
                needed_for: "Audio and video conversion, optimization, enhancement and size target.".into(),
                install_hint: FFMPEG_INSTALL.into(),
                download_url: FFMPEG_URL.into(),
            }
        }
    };
    (found, info)
}

const FFMPEG_INSTALL: &str = "FFmpeg is normally bundled with FilePool (tools\\ffmpeg.exe). If the file is missing, download it from ffmpeg.org, or run \"winget install Gyan.FFmpeg\", or set the path to ffmpeg.exe in Settings > Processing Engine.";

fn source_label(source: &str) -> &'static str {
    match source {
        "bundled" => "bundled with FilePool",
        "configured" => "path from Settings",
        "environment" => "environment variable",
        "path" => "system PATH",
        "system" => "standard install folder",
        _ => "auto-detected",
    }
}

fn detect_ffprobe(ffmpeg: Option<&FfmpegTool>, opts: &DetectOptions) -> (Option<PathBuf>, DependencyInfo) {
    let names = vec![exe_name("ffprobe")];
    let mut cands: Vec<Candidate> = Vec::new();
    let mut notes: Vec<String> = Vec::new();
    // Prefer ffprobe next to the resolved ffmpeg.
    if let Some(ff) = ffmpeg {
        if let Some(dir) = ff.exe.parent() {
            for n in &names {
                let p = dir.join(n);
                if p.is_file() {
                    cands.push(Candidate { path: p, source: if ff.source == "bundled" { "bundled" } else { "sibling" } });
                }
            }
        }
    }
    let (others, _) = collect_candidates("", FFPROBE_ENV, &names, opts, &[]);
    cands.extend(others);
    let mut found: Option<(PathBuf, String, Option<String>)> = None;
    for c in cands {
        match run_capture(&c.path, &["-version"], Duration::from_secs(15)) {
            Ok((true, text)) if text.contains("ffprobe version") => {
                let version = text.lines().next().map(|l| l.trim().to_string());
                found = Some((c.path, c.source.to_string(), version));
                break;
            }
            Ok((_, _)) => notes.push(format!("{} did not answer as FFprobe", c.path.display())),
            Err(e) => notes.push(e),
        }
    }
    let info = match &found {
        Some((p, src, ver)) => DependencyInfo {
            id: "ffprobe".into(),
            name: "FFprobe".into(),
            found: true,
            functional: true,
            path: Some(p.to_string_lossy().to_string()),
            version: ver.clone(),
            source: Some(src.clone()),
            detail: format!("Ready ({}). Used to read duration and verify output files.", source_label(src)),
            needed_for: "Reading media duration and verifying FFmpeg output.".into(),
            install_hint: "FFprobe ships together with FFmpeg (tools\\ffprobe.exe). Install FFmpeg or set FILEPOOL_FFPROBE.".into(),
            download_url: FFMPEG_URL.into(),
        },
        None => DependencyInfo {
            id: "ffprobe".into(),
            name: "FFprobe".into(),
            found: false,
            functional: false,
            path: None,
            version: None,
            source: None,
            detail: format!("FFprobe was not found. {} Media work still runs and uses FFmpeg's own input report, with a lighter output check.", notes.join(" ")),
            needed_for: "Reading media duration and verifying FFmpeg output.".into(),
            install_hint: "FFprobe ships together with FFmpeg (tools\\ffprobe.exe). Install FFmpeg or set FILEPOOL_FFPROBE.".into(),
            download_url: FFMPEG_URL.into(),
        },
    };
    (found.map(|(p, _, _)| p), info)
}

fn detect_libreoffice(settings: &Settings, opts: &DetectOptions, ms_office: &[String]) -> (Option<LibreOfficeTool>, DependencyInfo) {
    let names = vec![exe_name("soffice")];
    let extra = if opts.skip_system_dirs { Vec::new() } else { libreoffice_dirs() };
    let (cands, mut notes) = collect_candidates(&settings.engines.soffice_path, SOFFICE_ENV, &names, opts, &extra);
    let mut found: Option<LibreOfficeTool> = None;
    for c in cands {
        // On Windows soffice.com is the console wrapper: it reports exit codes and text output.
        let mut runner = c.path.clone();
        if c.path.file_name().map(|n| n.eq_ignore_ascii_case("soffice.exe")).unwrap_or(false) {
            let com = c.path.with_file_name("soffice.com");
            if com.is_file() {
                runner = com;
            }
        }
        match run_capture(&runner, &["--headless", "--version"], Duration::from_secs(40)) {
            Ok((_, text)) if text.to_lowercase().contains("libreoffice") => {
                let re = regex::Regex::new(r"LibreOffice\s+([0-9][0-9A-Za-z.\-]*)").ok();
                let version = re.and_then(|r| r.captures(&text)).map(|c| format!("LibreOffice {}", &c[1]));
                found = Some(LibreOfficeTool { exe: c.path, runner, source: c.source.to_string(), version });
                break;
            }
            Ok((_, _)) => notes.push(format!("{} did not answer as LibreOffice", c.path.display())),
            Err(e) => notes.push(e),
        }
    }
    let info = match &found {
        Some(lo) => DependencyInfo {
            id: "libreoffice".into(),
            name: "LibreOffice".into(),
            found: true,
            functional: true,
            path: Some(lo.exe.to_string_lossy().to_string()),
            version: lo.version.clone(),
            source: Some(lo.source.clone()),
            detail: format!("Ready ({}).", source_label(&lo.source)),
            needed_for: "Office documents and e-books: DOC, DOCX, ODT, PPT, PPTX, ODP, XLS, ODS, EPUB and others.".into(),
            install_hint: LIBREOFFICE_INSTALL.into(),
            download_url: LIBREOFFICE_URL.into(),
        },
        None => {
            notes.push("LibreOffice was not found.".into());
            let office_note = office_suite_note(ms_office);
            DependencyInfo {
                id: "libreoffice".into(),
                name: "LibreOffice".into(),
                found: false,
                functional: false,
                path: None,
                version: None,
                source: None,
                detail: format!("{} {}", notes.join(" "), office_note),
                needed_for: "Office documents and e-books: DOC, DOCX, ODT, PPT, PPTX, ODP, XLS, ODS, EPUB and others.".into(),
                install_hint: LIBREOFFICE_INSTALL.into(),
                download_url: LIBREOFFICE_URL.into(),
            }
        }
    };
    (found, info)
}

/// Tells the user what office suite was found when LibreOffice is missing.
fn office_suite_note(ms_office: &[String]) -> String {
    if ms_office.is_empty() {
        "Microsoft Office was not found on this computer either.".into()
    } else {
        format!(
            "Microsoft {} was found on this computer, but FilePool converts Office files with LibreOffice, not with Microsoft Office.",
            ms_office.join(", ")
        )
    }
}

const LIBREOFFICE_INSTALL: &str = "LibreOffice is not installed. FilePool uses LibreOffice for Word, Excel, PowerPoint and e-book conversions (it cannot use Microsoft Office directly). Install it with \"winget install TheDocumentFoundation.LibreOffice\" or from libreoffice.org, then click Recheck engines. You can also set the soffice.exe path in Settings > Processing Engine.";

fn detect_sevenzip(settings: &Settings, opts: &DetectOptions) -> (Option<SevenZipTool>, DependencyInfo) {
    let names = vec![exe_name("7z"), exe_name("7zz")];
    let extra = if opts.skip_system_dirs {
        Vec::new()
    } else {
        standard_dirs("7-Zip")
    };
    let (cands, mut notes) = collect_candidates(&settings.engines.sevenzip_path, SEVENZIP_ENV, &names, opts, &extra);
    let mut found: Option<SevenZipTool> = None;
    for c in cands {
        match run_capture(&c.path, &["i"], Duration::from_secs(15)) {
            Ok((true, text)) if text.contains("7-Zip") => {
                let re = regex::Regex::new(r"7-Zip[^0-9]{0,12}([0-9][0-9.]*)").ok();
                let version = re.and_then(|r| r.captures(&text)).map(|c| format!("7-Zip {}", &c[1]));
                found = Some(SevenZipTool { exe: c.path, source: c.source.to_string(), version });
                break;
            }
            Ok((_, _)) => notes.push(format!("{} did not answer as 7-Zip", c.path.display())),
            Err(e) => notes.push(e),
        }
    }
    let info = match &found {
        Some(z) => DependencyInfo {
            id: "7zip".into(),
            name: "7-Zip".into(),
            found: true,
            functional: true,
            path: Some(z.exe.to_string_lossy().to_string()),
            version: z.version.clone(),
            source: Some(z.source.clone()),
            detail: format!("Ready ({}). Used for RAR extraction and archive checks.", source_label(&z.source)),
            needed_for: "RAR extraction and verification (RAR archives cannot be created).".into(),
            install_hint: SEVENZIP_INSTALL.into(),
            download_url: SEVENZIP_URL.into(),
        },
        None => {
            notes.push("7-Zip was not found.".into());
            DependencyInfo {
                id: "7zip".into(),
                name: "7-Zip".into(),
                found: false,
                functional: false,
                path: None,
                version: None,
                source: None,
                detail: format!("{}. RAR extraction falls back to the built-in unrar reader.", notes.join(" ")),
                needed_for: "RAR extraction and verification (RAR archives cannot be created).".into(),
                install_hint: SEVENZIP_INSTALL.into(),
                download_url: SEVENZIP_URL.into(),
            }
        }
    };
    (found, info)
}

const SEVENZIP_INSTALL: &str = "7-Zip is normally bundled with FilePool (tools\\7z.exe). If the file is missing, download it from 7-zip.org, or run \"winget install 7zip.7zip\", or set the path to 7z.exe in Settings > Processing Engine.";

/// Detects all dependencies without the cache. Never fails: missing tools become report rows.
pub fn detect(settings: &Settings, opts: &DetectOptions) -> Dependencies {
    let (ffmpeg, ffmpeg_info) = detect_ffmpeg(settings, opts);
    let (ffprobe, ffprobe_info) = detect_ffprobe(ffmpeg.as_ref(), opts);
    let ms_office = if opts.skip_system_dirs { Vec::new() } else { detect_ms_office() };
    let (libreoffice, lo_info) = detect_libreoffice(settings, opts, &ms_office);
    let (sevenzip, seven_info) = detect_sevenzip(settings, opts);
    let mut ffmpeg = ffmpeg;
    if let Some(ff) = ffmpeg.as_mut() {
        ff.ffprobe = ffprobe;
    }
    Dependencies {
        ffmpeg,
        libreoffice,
        sevenzip,
        ms_office,
        report: vec![ffmpeg_info, ffprobe_info, lo_info, seven_info],
    }
}

impl Dependencies {
    /// FFmpeg or a clear error that says what is missing and how to fix it.
    pub fn require_ffmpeg(&self) -> Result<&FfmpegTool, crate::error::AppError> {
        self.ffmpeg.as_ref().ok_or_else(|| crate::error::AppError::msg(ffmpeg_missing_message()))
    }
    pub fn require_libreoffice(&self) -> Result<&LibreOfficeTool, crate::error::AppError> {
        self.libreoffice.as_ref().ok_or_else(|| crate::error::AppError::msg(libreoffice_missing_message()))
    }
    pub fn report(&self) -> &[DependencyInfo] {
        &self.report
    }
}

pub fn ffmpeg_missing_message() -> String {
    format!("FFmpeg is missing or not usable. {FFMPEG_INSTALL}")
}

pub fn libreoffice_missing_message() -> String {
    format!("LibreOffice is missing or not usable. {LIBREOFFICE_INSTALL}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_nothing_when_detection_is_disabled() {
        let settings = Settings::default();
        let deps = detect(&settings, &DetectOptions::none());
        assert!(deps.ffmpeg.is_none());
        assert!(deps.libreoffice.is_none());
        assert!(deps.sevenzip.is_none());
        assert!(deps.ms_office.is_empty());
        assert_eq!(deps.report.len(), 4);
        let lo_row = deps.report().iter().find(|r| r.id == "libreoffice").unwrap();
        assert!(lo_row.detail.contains("Microsoft Office was not found"), "{}", lo_row.detail);
        let note = office_suite_note(&["Word".to_string()]);
        assert!(note.contains("Microsoft Word was found"), "{note}");
        assert!(note.contains("not with Microsoft Office"), "{note}");
        for row in deps.report() {
            assert!(!row.found, "{} must not be found", row.id);
            assert!(!row.functional);
            assert!(!row.install_hint.is_empty());
            assert!(!row.download_url.is_empty());
        }
        let err = deps.require_ffmpeg().unwrap_err().to_string();
        assert!(err.contains("FFmpeg"));
        let err = deps.require_libreoffice().unwrap_err().to_string();
        assert!(err.contains("LibreOffice"));
        assert!(err.contains("winget install TheDocumentFoundation.LibreOffice"));
    }

    #[test]
    fn bundled_ffmpeg_and_7zip_are_found_in_the_source_tree() {
        // The repository ships resources/tools (FFmpeg, FFprobe, 7-Zip). If they were removed,
        // this test tells us instead of silently passing.
        let settings = Settings::default();
        let mut opts = DetectOptions::current();
        opts.skip_path = true;
        opts.skip_system_dirs = true;
        let deps = detect(&settings, &opts);
        let ff = deps.ffmpeg.as_ref().expect("bundled ffmpeg.exe must be found");
        assert_eq!(ff.source, "bundled");
        assert!(ff.version.as_deref().unwrap_or("").contains("ffmpeg version"));
        assert!(ff.ffprobe.is_some(), "bundled ffprobe.exe must be found next to ffmpeg");
        let z = deps.sevenzip.as_ref().expect("bundled 7z.exe must be found");
        assert_eq!(z.source, "bundled");
        assert!(z.version.as_deref().unwrap_or("").starts_with("7-Zip"));
    }
}
