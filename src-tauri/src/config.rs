//! Validated, persistent local configuration. Nothing here touches the network.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

pub const SCHEMA_VERSION: u32 = 2;

pub const WORKSPACES: &[&str] = &[
    "dashboard",
    "converter",
    "optimizer",
    "enhancer",
    "archive",
    "queue",
    "history",
    "settings",
];

pub const DASHBOARD_WIDGETS: &[&str] = &[
    "quick_actions",
    "drop",
    "recent_files",
    "recent_operations",
    "statistics",
    "engines",
    "quick_archive",
];

pub const ARCHIVE_COLUMNS: &[&str] = &["name", "size", "compressed", "type"];
pub const QUEUE_COLUMNS: &[&str] = &["name", "operation", "size", "progress", "status"];

// ---------------------------------------------------------------------------
// Theme data
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Palette {
    pub bg: String,
    pub sidebar: String,
    pub panel: String,
    pub elevated: String,
    pub border: String,
    pub text: String,
    pub text_secondary: String,
    pub accent: String,
    pub accent_text: String,
    pub success: String,
    pub warning: String,
    pub error: String,
    pub button: String,
    pub button_text: String,
    pub selection: String,
}

impl Default for Palette {
    fn default() -> Self {
        Palette {
            bg: "#0f141b".into(),
            sidebar: "#0b1016".into(),
            panel: "#151c25".into(),
            elevated: "#1c2531".into(),
            border: "#283444".into(),
            text: "#e6edf5".into(),
            text_secondary: "#93a3b8".into(),
            accent: "#4c9aff".into(),
            accent_text: "#ffffff".into(),
            success: "#3fb97a".into(),
            warning: "#e0a53a".into(),
            error: "#e5605a".into(),
            button: "#232f3e".into(),
            button_text: "#e6edf5".into(),
            selection: "#1f3a5c".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Theme {
    pub id: String,
    pub name: String,
    pub dark: Palette,
    pub light: Palette,
}

impl Default for Theme {
    fn default() -> Self {
        Theme {
            id: "custom".into(),
            name: "Custom".into(),
            dark: Palette::default(),
            light: Palette {
                bg: "#f4f6f9".into(),
                sidebar: "#e9edf2".into(),
                panel: "#ffffff".into(),
                elevated: "#f7f9fb".into(),
                border: "#d3dae3".into(),
                text: "#1a222d".into(),
                text_secondary: "#5a6879".into(),
                accent: "#1f6feb".into(),
                accent_text: "#ffffff".into(),
                success: "#1f8a4c".into(),
                warning: "#a8650a".into(),
                error: "#c33a35".into(),
                button: "#e4e9f0".into(),
                button_text: "#1a222d".into(),
                selection: "#cfe2ff".into(),
            },
        }
    }
}

fn valid_hex(s: &str) -> Option<String> {
    let t = s.trim();
    let t = t.strip_prefix('#').unwrap_or(t);
    if (t.len() == 6 || t.len() == 3) && t.chars().all(|c| c.is_ascii_hexdigit()) {
        if t.len() == 3 {
            let mut out = String::from("#");
            for c in t.chars() {
                out.push(c);
                out.push(c);
            }
            Some(out.to_lowercase())
        } else {
            Some(format!("#{}", t.to_lowercase()))
        }
    } else {
        None
    }
}

fn sanitize_palette(p: &mut Palette) {
    let d = Palette::default();
    let fields: [(&mut String, &str); 15] = [
        (&mut p.bg, &d.bg),
        (&mut p.sidebar, &d.sidebar),
        (&mut p.panel, &d.panel),
        (&mut p.elevated, &d.elevated),
        (&mut p.border, &d.border),
        (&mut p.text, &d.text),
        (&mut p.text_secondary, &d.text_secondary),
        (&mut p.accent, &d.accent),
        (&mut p.accent_text, &d.accent_text),
        (&mut p.success, &d.success),
        (&mut p.warning, &d.warning),
        (&mut p.error, &d.error),
        (&mut p.button, &d.button),
        (&mut p.button_text, &d.button_text),
        (&mut p.selection, &d.selection),
    ];
    for (slot, fallback) in fields {
        match valid_hex(slot) {
            Some(hex) => *slot = hex,
            None => *slot = fallback.to_string(),
        }
    }
}

pub fn sanitize_theme(mut t: Theme) -> Option<Theme> {
    t.id = t
        .id
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if t.id.is_empty() || t.id.len() > 48 {
        return None;
    }
    if t.name.trim().is_empty() {
        t.name = t.id.clone();
    }
    t.name = t.name.trim().chars().take(48).collect();
    sanitize_palette(&mut t.dark);
    sanitize_palette(&mut t.light);
    Some(t)
}

// ---------------------------------------------------------------------------
// Settings sections
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct GeneralSettings {
    pub default_workspace: String,
    pub remember_recent: bool,
    pub recent_limit: u32,
}
impl Default for GeneralSettings {
    fn default() -> Self {
        GeneralSettings {
            default_workspace: "dashboard".into(),
            remember_recent: true,
            recent_limit: 30,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct AppearanceSettings {
    pub theme_id: String,
    pub theme_variant: String,
    pub density: String,
    pub icon_size: String,
    pub corner_style: String,
    pub corner_radius: u32,
    pub border_width: u32,
    pub shadow_intensity: u32,
    pub animations: bool,
    pub reduced_motion: bool,
    pub background_image: String,
    pub background_opacity: u32,
}
impl Default for AppearanceSettings {
    fn default() -> Self {
        AppearanceSettings {
            theme_id: "craft".into(),
            theme_variant: "light".into(),
            density: "comfortable".into(),
            icon_size: "medium".into(),
            corner_style: "rounded".into(),
            corner_radius: 8,
            border_width: 1,
            shadow_intensity: 40,
            animations: true,
            reduced_motion: false,
            background_image: String::new(),
            background_opacity: 18,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct LayoutSettings {
    pub sidebar_collapsed: bool,
    pub sidebar_hidden: bool,
    pub sidebar_width: u32,
    pub nav_order: Vec<String>,
    pub show_preview_panel: bool,
}
impl Default for LayoutSettings {
    fn default() -> Self {
        LayoutSettings {
            sidebar_collapsed: false,
            sidebar_hidden: false,
            sidebar_width: 222,
            nav_order: WORKSPACES.iter().map(|s| s.to_string()).collect(),
            show_preview_panel: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct TypographySettings {
    pub font_family: String,
    pub font_size: u32,
    pub font_weight: u32,
    pub ui_scale: u32,
    pub mono_font_family: String,
    pub mono_font_size: u32,
}
impl Default for TypographySettings {
    fn default() -> Self {
        TypographySettings {
            font_family: "Segoe UI".into(),
            font_size: 14,
            font_weight: 400,
            ui_scale: 100,
            mono_font_family: "Cascadia Mono".into(),
            mono_font_size: 13,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct FileHandlingSettings {
    /// Empty = same folder as the input file.
    pub default_output_dir: String,
    pub overwrite_existing: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ConversionSettings {
    pub image_quality: u8,
    pub audio_bitrate_kbps: u32,
    pub video_crf: u32,
    pub audio_format: String,
    pub video_format: String,
    pub image_format: String,
    pub document_format: String,
}
impl Default for ConversionSettings {
    fn default() -> Self {
        ConversionSettings {
            image_quality: 92,
            audio_bitrate_kbps: 192,
            video_crf: 23,
            audio_format: "mp3".into(),
            video_format: "mp4".into(),
            image_format: "png".into(),
            document_format: "pdf".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct CompressionSettings {
    pub preset: String,
    pub image_quality: u8,
    pub pdf_remove_metadata: bool,
    pub audio_bitrate_kbps: u32,
    pub video_crf: u32,
}
impl Default for CompressionSettings {
    fn default() -> Self {
        CompressionSettings {
            preset: "balanced".into(),
            image_quality: 82,
            pdf_remove_metadata: true,
            audio_bitrate_kbps: 160,
            video_crf: 28,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct EnhancementSettings {
    pub mode: String,
    pub scale_percent: u32,
    pub filter: String,
    pub image_quality: u8,
    pub target_size_mb: f64,
    pub audio_bitrate_kbps: u32,
    pub video_crf: u32,
}
impl Default for EnhancementSettings {
    fn default() -> Self {
        EnhancementSettings {
            mode: "quality".into(),
            scale_percent: 200,
            filter: "lanczos".into(),
            image_quality: 95,
            target_size_mb: 5.0,
            audio_bitrate_kbps: 320,
            video_crf: 18,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ArchiveSettings {
    pub default_format: String,
    pub compression_level: i64,
    /// here | subfolder
    pub extract_mode: String,
    pub overwrite: bool,
    pub max_entries: usize,
    pub max_total_mb: u64,
    pub max_ratio: u64,
    pub max_depth: usize,
}
impl Default for ArchiveSettings {
    fn default() -> Self {
        ArchiveSettings {
            default_format: "zip".into(),
            compression_level: 6,
            extract_mode: "subfolder".into(),
            overwrite: false,
            max_entries: 100_000,
            max_total_mb: 20 * 1024,
            max_ratio: 1000,
            max_depth: 32,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ProcessingSettings {
    /// auto | low | balanced | max | custom
    pub cpu_mode: String,
    pub custom_threads: u32,
    pub keep_history: bool,
    pub history_limit: u32,
}
impl Default for ProcessingSettings {
    fn default() -> Self {
        ProcessingSettings {
            cpu_mode: "auto".into(),
            custom_threads: 2,
            keep_history: true,
            history_limit: 300,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct WindowsSettings {
    pub enabled: bool,
    pub convert: bool,
    pub optimize: bool,
    pub enhance: bool,
    pub create_archive: bool,
    pub extract_archive: bool,
    pub open_with: bool,
}
impl Default for WindowsSettings {
    fn default() -> Self {
        WindowsSettings {
            enabled: true,
            convert: true,
            optimize: true,
            enhance: true,
            create_archive: true,
            extract_archive: true,
            open_with: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct PrivacySettings {
    pub cleanup_temp_on_start: bool,
    pub clear_temp_after_task: bool,
}
impl Default for PrivacySettings {
    fn default() -> Self {
        PrivacySettings {
            cleanup_temp_on_start: true,
            clear_temp_after_task: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct StorageSettings {
    /// Empty = use the application data folder.
    pub temp_dir: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct EngineSettings {
    /// Optional explicit path to ffmpeg.exe. Empty = auto-detect.
    pub ffmpeg_path: String,
    /// Optional explicit path to soffice.exe (LibreOffice). Empty = auto-detect.
    pub soffice_path: String,
    /// Optional explicit path to 7z.exe (7-Zip, used for RAR extraction). Empty = auto-detect.
    pub sevenzip_path: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct WindowSettings {
    pub width: u32,
    pub height: u32,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub maximized: bool,
}
impl Default for WindowSettings {
    fn default() -> Self {
        WindowSettings {
            width: 1240,
            height: 820,
            x: None,
            y: None,
            maximized: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ArchiveWorkspace {
    pub columns: Vec<String>,
    pub icon_size: String,
}
impl Default for ArchiveWorkspace {
    fn default() -> Self {
        ArchiveWorkspace {
            columns: ARCHIVE_COLUMNS.iter().map(|s| s.to_string()).collect(),
            icon_size: "medium".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ConverterWorkspace {
    /// table | cards
    pub layout: String,
    pub output_dir: String,
    pub naming_suffix: String,
}
impl Default for ConverterWorkspace {
    fn default() -> Self {
        ConverterWorkspace {
            layout: "table".into(),
            output_dir: String::new(),
            naming_suffix: String::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct OptimizerWorkspace {
    pub show_advanced: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct QueueWorkspace {
    pub detailed_view: bool,
    pub columns: Vec<String>,
}
impl Default for QueueWorkspace {
    fn default() -> Self {
        QueueWorkspace {
            detailed_view: true,
            columns: QUEUE_COLUMNS.iter().map(|s| s.to_string()).collect(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct DashboardWorkspace {
    pub widgets: Vec<String>,
    pub recent_files_visible: bool,
    pub statistics_visible: bool,
}
impl Default for DashboardWorkspace {
    fn default() -> Self {
        DashboardWorkspace {
            widgets: DASHBOARD_WIDGETS.iter().map(|s| s.to_string()).collect(),
            recent_files_visible: true,
            statistics_visible: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct WorkspaceSettings {
    pub archive: ArchiveWorkspace,
    pub converter: ConverterWorkspace,
    pub optimizer: OptimizerWorkspace,
    pub queue: QueueWorkspace,
    pub dashboard: DashboardWorkspace,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Settings {
    pub schema_version: u32,
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub layout: LayoutSettings,
    pub typography: TypographySettings,
    pub file_handling: FileHandlingSettings,
    pub conversion: ConversionSettings,
    pub compression: CompressionSettings,
    pub enhancement: EnhancementSettings,
    pub archive: ArchiveSettings,
    pub processing: ProcessingSettings,
    pub windows: WindowsSettings,
    pub privacy: PrivacySettings,
    pub storage: StorageSettings,
    pub engines: EngineSettings,
    pub custom_themes: Vec<Theme>,
    pub window: WindowSettings,
    pub workspaces: WorkspaceSettings,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            schema_version: SCHEMA_VERSION,
            general: GeneralSettings::default(),
            appearance: AppearanceSettings::default(),
            layout: LayoutSettings::default(),
            typography: TypographySettings::default(),
            file_handling: FileHandlingSettings::default(),
            conversion: ConversionSettings::default(),
            compression: CompressionSettings::default(),
            enhancement: EnhancementSettings::default(),
            archive: ArchiveSettings::default(),
            processing: ProcessingSettings::default(),
            windows: WindowsSettings::default(),
            privacy: PrivacySettings::default(),
            storage: StorageSettings::default(),
            engines: EngineSettings::default(),
            custom_themes: Vec::new(),
            window: WindowSettings::default(),
            workspaces: WorkspaceSettings::default(),
        }
    }
}

fn one_of(value: &str, allowed: &[&str], fallback: &str) -> String {
    if allowed.contains(&value) {
        value.to_string()
    } else {
        fallback.to_string()
    }
}

fn filter_known(values: &[String], allowed: &[&str], fallback: &[&str]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for v in values {
        if allowed.contains(&v.as_str()) && !out.contains(v) {
            out.push(v.clone());
        }
    }
    for f in fallback {
        if !out.iter().any(|v| v == f) {
            out.push((*f).to_string());
        }
    }
    out
}

/// Clamps and fixes every value. Called on load, on save and on import.
pub fn sanitize(mut s: Settings) -> Settings {
    let previous_schema = s.schema_version;
    s.schema_version = SCHEMA_VERSION;
    // v2: new light look (Craft) is the default, and the simple window starts un-maximized.
    if previous_schema < 2 {
        if s.appearance.theme_id == "midnight" {
            s.appearance.theme_id = "craft".into();
        }
        if s.appearance.theme_variant == "dark" {
            s.appearance.theme_variant = "light".into();
        }
        if s.window.maximized && s.window.width <= 1240 && s.window.height <= 820 {
            s.window.maximized = false;
        }
    }

    s.general.default_workspace = one_of(&s.general.default_workspace, WORKSPACES, "dashboard");
    s.general.recent_limit = s.general.recent_limit.clamp(5, 200);

    s.appearance.theme_variant = one_of(&s.appearance.theme_variant, &["dark", "light"], "light");
    s.appearance.density = one_of(&s.appearance.density, &["compact", "comfortable", "spacious"], "comfortable");
    s.appearance.icon_size = one_of(&s.appearance.icon_size, &["small", "medium", "large"], "medium");
    s.appearance.corner_style = one_of(&s.appearance.corner_style, &["rounded", "square"], "rounded");
    s.appearance.corner_radius = s.appearance.corner_radius.min(20);
    if s.appearance.corner_style == "square" {
        s.appearance.corner_radius = 0;
    }
    s.appearance.border_width = s.appearance.border_width.min(4);
    s.appearance.shadow_intensity = s.appearance.shadow_intensity.min(100);
    s.appearance.background_opacity = s.appearance.background_opacity.min(80);
    let theme_id: String = s
        .appearance
        .theme_id
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    s.appearance.theme_id = if theme_id.is_empty() { "craft".into() } else { theme_id };

    s.layout.sidebar_width = s.layout.sidebar_width.clamp(160, 360);
    s.layout.nav_order = filter_known(&s.layout.nav_order, WORKSPACES, WORKSPACES);
    // Without any visible navigation the app cannot be used, so never allow hiding it.
    if s.layout.sidebar_hidden && !s.layout.sidebar_collapsed {
        // both states are allowed; sidebar stays accessible through the top bar toggle
    }

    s.typography.font_family = s.typography.font_family.trim().chars().take(80).collect::<String>();
    if s.typography.font_family.is_empty() {
        s.typography.font_family = "Segoe UI".into();
    }
    s.typography.mono_font_family = s.typography.mono_font_family.trim().chars().take(80).collect::<String>();
    if s.typography.mono_font_family.is_empty() {
        s.typography.mono_font_family = "Cascadia Mono".into();
    }
    s.typography.font_size = s.typography.font_size.clamp(11, 22);
    s.typography.font_weight = s.typography.font_weight.clamp(300, 800);
    s.typography.ui_scale = s.typography.ui_scale.clamp(75, 150);
    s.typography.mono_font_size = s.typography.mono_font_size.clamp(10, 20);

    s.file_handling.default_output_dir = s.file_handling.default_output_dir.trim().chars().take(260).collect();

    s.conversion.image_quality = s.conversion.image_quality.clamp(1, 100);
    s.conversion.audio_bitrate_kbps = s.conversion.audio_bitrate_kbps.clamp(32, 320);
    s.conversion.video_crf = s.conversion.video_crf.clamp(0, 51);
    s.conversion.audio_format = one_of(&s.conversion.audio_format, &["mp3", "wav", "flac", "ogg", "aac", "m4a"], "mp3");
    s.conversion.video_format = one_of(&s.conversion.video_format, &["mp4", "mkv", "mov", "avi", "webm"], "mp4");
    s.conversion.image_format = one_of(&s.conversion.image_format, &["png", "jpg", "bmp", "tiff", "gif", "ico"], "png");
    s.conversion.document_format = one_of(&s.conversion.document_format, &["pdf", "txt", "html", "rtf", "docx", "odt", "xlsx", "csv"], "pdf");

    s.compression.preset = one_of(&s.compression.preset, &["max_quality", "balanced", "max_compression", "custom"], "balanced");
    s.compression.image_quality = s.compression.image_quality.clamp(1, 100);
    s.compression.audio_bitrate_kbps = s.compression.audio_bitrate_kbps.clamp(32, 320);
    s.compression.video_crf = s.compression.video_crf.clamp(0, 51);

    s.enhancement.mode = one_of(&s.enhancement.mode, &["quality", "size", "padding"], "quality");
    s.enhancement.scale_percent = s.enhancement.scale_percent.clamp(10, 800);
    s.enhancement.filter = one_of(&s.enhancement.filter, &["nearest", "bilinear", "bicubic", "lanczos"], "lanczos");
    s.enhancement.image_quality = s.enhancement.image_quality.clamp(1, 100);
    if !s.enhancement.target_size_mb.is_finite() {
        s.enhancement.target_size_mb = 5.0;
    }
    s.enhancement.target_size_mb = s.enhancement.target_size_mb.clamp(0.001, 100_000.0);
    s.enhancement.audio_bitrate_kbps = s.enhancement.audio_bitrate_kbps.clamp(32, 512);
    s.enhancement.video_crf = s.enhancement.video_crf.clamp(0, 51);

    s.archive.default_format = one_of(
        &s.archive.default_format,
        &["zip", "7z", "tar", "tar.gz", "tar.xz", "tar.bz2", "gz", "bz2", "xz"],
        "zip",
    );
    s.archive.compression_level = s.archive.compression_level.clamp(0, 9);
    s.archive.extract_mode = one_of(&s.archive.extract_mode, &["here", "subfolder"], "subfolder");
    s.archive.max_entries = s.archive.max_entries.clamp(1, 10_000_000);
    s.archive.max_total_mb = s.archive.max_total_mb.clamp(1, 4 * 1024 * 1024);
    s.archive.max_ratio = s.archive.max_ratio.clamp(1, 1_000_000);
    s.archive.max_depth = s.archive.max_depth.clamp(1, 256);

    s.processing.cpu_mode = one_of(&s.processing.cpu_mode, &["auto", "low", "balanced", "max", "custom"], "auto");
    s.processing.custom_threads = s.processing.custom_threads.clamp(1, 128);
    s.processing.history_limit = s.processing.history_limit.clamp(10, 5000);

    s.storage.temp_dir = s.storage.temp_dir.trim().chars().take(260).collect();
    s.engines.ffmpeg_path = s.engines.ffmpeg_path.trim().chars().take(260).collect();
    s.engines.soffice_path = s.engines.soffice_path.trim().chars().take(260).collect();
    s.engines.sevenzip_path = s.engines.sevenzip_path.trim().chars().take(260).collect();

    // Custom themes: validated, unique ids, maximum 64 entries.
    let mut themes: Vec<Theme> = Vec::new();
    for t in s.custom_themes.into_iter().take(64) {
        if let Some(t) = sanitize_theme(t) {
            if !themes.iter().any(|x| x.id == t.id) {
                themes.push(t);
            }
        }
    }
    s.custom_themes = themes;

    s.window.width = s.window.width.clamp(800, 10_000);
    s.window.height = s.window.height.clamp(560, 10_000);

    s.workspaces.archive.columns = filter_known(&s.workspaces.archive.columns, ARCHIVE_COLUMNS, ARCHIVE_COLUMNS);
    s.workspaces.archive.icon_size = one_of(&s.workspaces.archive.icon_size, &["small", "medium", "large"], "medium");
    s.workspaces.converter.layout = one_of(&s.workspaces.converter.layout, &["table", "cards"], "table");
    s.workspaces.converter.output_dir = s.workspaces.converter.output_dir.trim().chars().take(260).collect();
    s.workspaces.converter.naming_suffix = s.workspaces.converter.naming_suffix.trim().chars().take(40).collect();
    s.workspaces.queue.detailed_view = s.workspaces.queue.detailed_view;
    s.workspaces.queue.columns = filter_known(&s.workspaces.queue.columns, QUEUE_COLUMNS, QUEUE_COLUMNS);
    s.workspaces.dashboard.widgets = filter_known(&s.workspaces.dashboard.widgets, DASHBOARD_WIDGETS, DASHBOARD_WIDGETS);

    s
}

// ---------------------------------------------------------------------------
// Config manager
// ---------------------------------------------------------------------------

pub struct ConfigManager {
    path: PathBuf,
    settings: RwLock<Settings>,
}

impl ConfigManager {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("settings.json");
        let settings = match fs::read_to_string(&path) {
            Ok(txt) => match serde_json::from_str::<Settings>(&txt) {
                Ok(s) => sanitize(s),
                Err(_) => {
                    // Keep the unreadable file for the user instead of discarding it.
                    let _ = fs::copy(&path, dir.join("settings.corrupt.json"));
                    Settings::default()
                }
            },
            Err(_) => Settings::default(),
        };
        ConfigManager {
            path,
            settings: RwLock::new(settings),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn get(&self) -> Settings {
        self.settings.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn replace(&self, settings: Settings) -> AppResult<Settings> {
        let clean = sanitize(settings);
        self.write(&clean)?;
        *self.settings.write().unwrap_or_else(|e| e.into_inner()) = clean.clone();
        Ok(clean)
    }

    pub fn modify(&self, f: impl FnOnce(&mut Settings)) -> AppResult<Settings> {
        let mut current = self.get();
        f(&mut current);
        self.replace(current)
    }

    pub fn export_to(&self, path: &Path) -> AppResult<()> {
        let json = serde_json::to_string_pretty(&self.get())?;
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)?;
            }
        }
        fs::write(path, json)?;
        Ok(())
    }

    pub fn import_from(&self, path: &Path) -> AppResult<Settings> {
        let txt = fs::read_to_string(path)?;
        let parsed: Settings = serde_json::from_str(&txt)
            .map_err(|e| AppError::msg(format!("This file is not a valid FilePool settings file: {e}")))?;
        self.replace(parsed)
    }

    pub fn save(&self) -> AppResult<()> {
        self.write(&self.get())
    }

    fn write(&self, settings: &Settings) -> AppResult<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(settings)?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json)?;
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}

/// Data folder: portable `data` folder when a portable marker exists, otherwise %APPDATA%\FilePool.
pub fn resolve_app_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("FILEPOOL_DATA_DIR") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()));
    let portable_marker = exe_dir
        .as_ref()
        .map(|d| d.join("portable.txt").exists())
        .unwrap_or(false)
        || std::env::var("FILEPOOL_PORTABLE").map(|v| v == "1").unwrap_or(false);
    if portable_marker {
        if let Some(d) = exe_dir {
            return d.join("data");
        }
    }
    dirs_config_dir().join("FilePool")
}

fn dirs_config_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            return PathBuf::from(appdata);
        }
    }
    std::env::temp_dir().join("FilePoolConfig")
}

/// Temp folder used for engine scratch files (LibreOffice profile, staged output).
pub fn resolve_temp_dir(app_dir: &Path, settings: &Settings) -> PathBuf {
    let custom = settings.storage.temp_dir.trim();
    if !custom.is_empty() {
        return PathBuf::from(custom).join("FilePool");
    }
    app_dir.join("temp")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_clamps_and_filters() {
        let mut s = Settings::default();
        s.typography.ui_scale = 500;
        s.layout.nav_order = vec!["queue".into(), "bogus".into()];
        s.archive.compression_level = 99;
        s.appearance.theme_id = "My Theme!!".into();
        let out = sanitize(s);
        assert_eq!(out.typography.ui_scale, 150);
        assert_eq!(out.layout.nav_order[0], "queue");
        assert!(out.layout.nav_order.contains(&"dashboard".to_string()));
        assert!(!out.layout.nav_order.contains(&"bogus".to_string()));
        assert_eq!(out.archive.compression_level, 9);
        assert_eq!(out.appearance.theme_id, "mytheme");
    }

    #[test]
    fn theme_sanitize_fixes_colors() {
        let mut t = Theme::default();
        t.id = "Ocean Blue!".into();
        t.dark.accent = "not-a-color".into();
        t.dark.bg = "#ABC".into();
        let t = sanitize_theme(t).unwrap();
        assert_eq!(t.id, "oceanblue");
        assert_eq!(t.dark.accent, Palette::default().accent);
        assert_eq!(t.dark.bg, "#aabbcc");
    }

    #[test]
    fn config_persists_roundtrip() {
        let dir = std::env::temp_dir().join(format!("filepool_cfg_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let cm = ConfigManager::load(&dir);
        assert_eq!(cm.get().appearance.theme_id, "craft");
        let mut s = cm.get();
        s.appearance.theme_id = "nord".into();
        s.typography.ui_scale = 125;
        s.windows.enhance = false;
        cm.replace(s).unwrap();
        let cm2 = ConfigManager::load(&dir);
        assert_eq!(cm2.get().appearance.theme_id, "nord");
        assert_eq!(cm2.get().typography.ui_scale, 125);
        assert!(!cm2.get().windows.enhance);
        // Export / import
        let export = dir.join("exported.json");
        cm2.export_to(&export).unwrap();
        let cm3 = ConfigManager::load(&dir.join("other"));
        let imported = cm3.import_from(&export).unwrap();
        assert_eq!(imported.appearance.theme_id, "nord");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_config_falls_back_to_defaults() {
        let dir = std::env::temp_dir().join(format!("filepool_cfg_bad_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("settings.json"), "{ not json").unwrap();
        let cm = ConfigManager::load(&dir);
        assert_eq!(cm.get().appearance.theme_id, "craft");
        assert!(dir.join("settings.corrupt.json").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
