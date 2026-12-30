//! Shared data types used by commands, the queue and the frontend.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    Image,
    Audio,
    Video,
    Pdf,
    Document,
    Spreadsheet,
    Presentation,
    Ebook,
    Archive,
    Other,
}

pub const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "ico"];
pub const AUDIO_EXTS: &[&str] = &["mp3", "wav", "flac", "ogg", "aac", "m4a"];
pub const VIDEO_EXTS: &[&str] = &["mp4", "mkv", "mov", "avi", "webm"];
pub const DOC_EXTS: &[&str] = &["doc", "docx", "odt", "rtf", "txt", "html", "htm", "md"];
pub const SHEET_EXTS: &[&str] = &["xls", "xlsx", "ods", "csv"];
pub const SLIDE_EXTS: &[&str] = &["ppt", "pptx", "odp"];
pub const EBOOK_EXTS: &[&str] = &["epub", "mobi", "azw3"];
pub const ARCHIVE_EXTS: &[&str] = &["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "tbz", "tbz2", "xz", "txz"];

pub fn ext_of(path: &std::path::Path) -> String {
    path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

pub fn kind_from_ext(ext: &str) -> FileKind {
    let ext = ext.to_lowercase();
    if IMAGE_EXTS.contains(&ext.as_str()) {
        FileKind::Image
    } else if AUDIO_EXTS.contains(&ext.as_str()) {
        FileKind::Audio
    } else if VIDEO_EXTS.contains(&ext.as_str()) {
        FileKind::Video
    } else if ext == "pdf" {
        FileKind::Pdf
    } else if DOC_EXTS.contains(&ext.as_str()) {
        FileKind::Document
    } else if SHEET_EXTS.contains(&ext.as_str()) {
        FileKind::Spreadsheet
    } else if SLIDE_EXTS.contains(&ext.as_str()) {
        FileKind::Presentation
    } else if EBOOK_EXTS.contains(&ext.as_str()) {
        FileKind::Ebook
    } else if ARCHIVE_EXTS.contains(&ext.as_str()) {
        FileKind::Archive
    } else {
        FileKind::Other
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub ext: String,
    pub kind: FileKind,
    pub is_dir: bool,
    pub exists: bool,
}

impl FileEntry {
    pub fn from_path(path: &std::path::Path) -> Self {
        let meta = std::fs::metadata(path).ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let ext = if is_dir { String::new() } else { ext_of(path) };
        FileEntry {
            path: path.to_string_lossy().to_string(),
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| path.to_string_lossy().to_string()),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            kind: if is_dir { FileKind::Other } else { kind_from_ext(&ext) },
            ext,
            is_dir,
            exists: meta.is_some(),
        }
    }
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct ConvertParams {
    /// Target file extension (lower case, no dot).
    pub target: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct OptimizeParams {
    /// max_quality | balanced | max_compression | custom
    pub preset: String,
    pub image_quality: Option<u8>,
    pub image_scale_percent: Option<u32>,
    pub audio_bitrate_kbps: Option<u32>,
    pub video_crf: Option<u32>,
    pub video_preset: Option<String>,
    pub video_max_height: Option<u32>,
    pub video_max_fps: Option<u32>,
    pub pdf_remove_metadata: Option<bool>,
}

impl Default for OptimizeParams {
    fn default() -> Self {
        OptimizeParams {
            preset: "balanced".into(),
            image_quality: None,
            image_scale_percent: None,
            audio_bitrate_kbps: None,
            video_crf: None,
            video_preset: None,
            video_max_height: None,
            video_max_fps: None,
            pdf_remove_metadata: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct EnhanceParams {
    /// quality | size | padding
    pub mode: String,
    pub scale_percent: Option<u32>,
    /// nearest | bilinear | bicubic | lanczos
    pub filter: Option<String>,
    pub image_quality: Option<u8>,
    pub target_bytes: Option<u64>,
    pub video_crf: Option<u32>,
    pub video_fps: Option<u32>,
    pub audio_bitrate_kbps: Option<u32>,
}

impl Default for EnhanceParams {
    fn default() -> Self {
        EnhanceParams {
            mode: "quality".into(),
            scale_percent: None,
            filter: None,
            image_quality: None,
            target_bytes: None,
            video_crf: None,
            video_fps: None,
            audio_bitrate_kbps: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct ArchiveCreateParams {
    /// zip | 7z | tar | tar.gz | tar.xz | tar.bz2 | gz | bz2 | xz
    pub format: String,
    pub password: Option<String>,
    pub level: Option<i64>,
    pub archive_name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ArchiveExtractParams {
    pub password: Option<String>,
    /// Explicit destination directory. Overrides `subfolder`.
    pub destination: Option<PathBuf>,
    /// true → create a sub-folder named after the archive inside the output directory.
    pub subfolder: bool,
    pub limits: ArchiveLimits,
}

impl Default for ArchiveExtractParams {
    fn default() -> Self {
        ArchiveExtractParams {
            password: None,
            destination: None,
            subfolder: false,
            limits: ArchiveLimits::default(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct ArchiveTestParams {
    pub password: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct ArchiveLimits {
    pub max_entries: usize,
    pub max_total_bytes: u64,
    /// Maximum allowed uncompressed/compressed ratio for large archives.
    pub max_ratio: u64,
    pub max_depth: usize,
    pub max_memory_kb: usize,
}

impl Default for ArchiveLimits {
    fn default() -> Self {
        ArchiveLimits {
            max_entries: 100_000,
            max_total_bytes: 20 * 1024 * 1024 * 1024,
            max_ratio: 1000,
            max_depth: 32,
            max_memory_kb: 512 * 1024,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Operation {
    Convert(ConvertParams),
    Optimize(OptimizeParams),
    Enhance(EnhanceParams),
    ArchiveCreate(ArchiveCreateParams),
    ArchiveExtract(ArchiveExtractParams),
    ArchiveTest(ArchiveTestParams),
}

impl Operation {
    pub fn kind(&self) -> &'static str {
        match self {
            Operation::Convert(_) => "convert",
            Operation::Optimize(_) => "optimize",
            Operation::Enhance(_) => "enhance",
            Operation::ArchiveCreate(_) => "archive_create",
            Operation::ArchiveExtract(_) => "archive_extract",
            Operation::ArchiveTest(_) => "archive_test",
        }
    }

    pub fn label(&self) -> String {
        match self {
            Operation::Convert(p) => format!("Convert → {}", p.target.to_uppercase()),
            Operation::Optimize(p) => format!("Optimize ({})", p.preset.replace('_', " ")),
            Operation::Enhance(p) => match p.mode.as_str() {
                "padding" => "Enhance (padding)".into(),
                "size" => "Enhance (size target)".into(),
                _ => "Enhance (quality)".into(),
            },
            Operation::ArchiveCreate(p) => format!("Create {} archive", p.format),
            Operation::ArchiveExtract(_) => "Extract archive".into(),
            Operation::ArchiveTest(_) => "Test archive".into(),
        }
    }
}

/// New job request from the frontend or CLI.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct JobRequest {
    pub id: String,
    pub operation: Operation,
    pub inputs: Vec<PathBuf>,
    pub output_dir: Option<PathBuf>,
    #[serde(default)]
    pub overwrite: bool,
    /// Optional display title for the task.
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RecentFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: FileKind,
    pub used_at: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Progress {
    pub fraction: Option<f32>,
    pub message: Option<String>,
}

impl Progress {
    pub fn fraction(f: f32) -> Self {
        Progress { fraction: Some(f.clamp(0.0, 1.0)), message: None }
    }
    pub fn message(m: impl Into<String>) -> Self {
        Progress { fraction: None, message: Some(m.into()) }
    }
}
