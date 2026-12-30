//! Runtime capabilities. The frontend only shows formats that the backend can really
//! process on this machine (for example audio targets only when FFmpeg is found).

use crate::archive::{CREATE_FORMATS, EXTRACT_FORMATS};
use crate::config::Settings;
use crate::deps::{self, Dependencies, DependencyInfo};
use crate::image_ops::ENCODE_EXTS;
use crate::media::{AUDIO_TARGETS, VIDEO_TARGETS};
use crate::types::{AUDIO_EXTS, DOC_EXTS, EBOOK_EXTS, IMAGE_EXTS, SHEET_EXTS, SLIDE_EXTS, VIDEO_EXTS};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize, Clone, Debug)]
pub struct EngineInfo {
    pub ffmpeg_available: bool,
    pub ffmpeg_version: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_available: bool,
    pub ffprobe_path: Option<String>,
    pub libreoffice_available: bool,
    pub libreoffice_path: Option<String>,
    pub libreoffice_version: Option<String>,
    pub sevenzip_available: bool,
    pub sevenzip_path: Option<String>,
    pub sevenzip_version: Option<String>,
    /// Microsoft Office apps found (e.g. "Word"). Not used for conversion; the UI uses it
    /// to word the missing-LibreOffice prompt correctly.
    pub ms_office_apps: Vec<String>,
    /// Full dependency report with sources, paths, versions and install instructions.
    pub dependencies: Vec<DependencyInfo>,
}

fn engine_info_from(deps: &Dependencies) -> EngineInfo {
    let ffmpeg = deps.ffmpeg.as_ref();
    let ffprobe = ffmpeg.and_then(|f| f.ffprobe.as_ref());
    let lo = deps.libreoffice.as_ref();
    let zip = deps.sevenzip.as_ref();
    EngineInfo {
        ffmpeg_available: ffmpeg.is_some(),
        ffmpeg_version: ffmpeg.and_then(|f| f.version.clone()),
        ffmpeg_path: ffmpeg.map(|f| f.exe.to_string_lossy().to_string()),
        ffprobe_available: ffprobe.is_some(),
        ffprobe_path: ffprobe.map(|p| p.to_string_lossy().to_string()),
        libreoffice_available: lo.is_some(),
        libreoffice_path: lo.map(|l| l.exe.to_string_lossy().to_string()),
        libreoffice_version: lo.and_then(|l| l.version.clone()),
        sevenzip_available: zip.is_some(),
        sevenzip_path: zip.map(|z| z.exe.to_string_lossy().to_string()),
        sevenzip_version: zip.and_then(|z| z.version.clone()),
        ms_office_apps: deps.ms_office.clone(),
        dependencies: deps.report().to_vec(),
    }
}

pub fn engine_info(settings: &Settings) -> EngineInfo {
    engine_info_from(&deps::resolve(settings))
}

#[derive(Serialize, Clone, Debug)]
pub struct Capabilities {
    pub engines: EngineInfo,
    /// Source extension → list of target extensions that really work on this machine.
    pub conversions: BTreeMap<String, Vec<String>>,
    pub optimize_kinds: Vec<String>,
    pub enhance_kinds: Vec<String>,
    pub padding_supported: bool,
    pub archive_create_formats: Vec<String>,
    pub archive_extract_formats: Vec<String>,
    pub image_encode_targets: Vec<String>,
    pub audio_targets: Vec<String>,
    pub video_targets: Vec<String>,
}

fn same_format(from: &str, target: &str) -> bool {
    if from == target {
        return true;
    }
    matches!((from, target), ("jpeg", "jpg") | ("jpg", "jpeg") | ("htm", "html") | ("html", "htm") | ("tif", "tiff") | ("tiff", "tif"))
}

fn push_targets(out: &mut Vec<String>, from: &str, targets: &[&str]) {
    for t in targets {
        if !same_format(from, t) && !out.iter().any(|x| x == t) {
            out.push((*t).to_string());
        }
    }
}

/// Targets offered for a given source extension.
pub fn convert_targets(from: &str, ffmpeg: bool, soffice: bool) -> Vec<String> {
    let from = from.to_lowercase();
    let mut out: Vec<String> = Vec::new();
    if IMAGE_EXTS.contains(&from.as_str()) {
        push_targets(&mut out, &from, &["png", "jpg", "bmp", "gif", "tiff", "ico"]);
    }
    if AUDIO_EXTS.contains(&from.as_str()) && ffmpeg {
        push_targets(&mut out, &from, AUDIO_TARGETS);
    }
    if VIDEO_EXTS.contains(&from.as_str()) && ffmpeg {
        push_targets(&mut out, &from, VIDEO_TARGETS);
    }
    if from == "pdf" {
        push_targets(&mut out, &from, &["txt"]);
        if soffice {
            // LibreOffice opens PDF in Draw: HTML and ODT export work, Word (docx) export does not.
            push_targets(&mut out, &from, &["html", "odt"]);
        }
    }
    if matches!(from.as_str(), "txt" | "md" | "html" | "htm" | "rtf") {
        push_targets(&mut out, &from, &["txt", "html", "pdf", "rtf"]);
        if soffice {
            push_targets(&mut out, &from, &["docx", "odt"]);
        }
    }
    if matches!(from.as_str(), "csv" | "xlsx" | "xls" | "ods") {
        push_targets(&mut out, &from, &["csv", "xlsx", "html", "txt"]);
        if soffice {
            push_targets(&mut out, &from, &["pdf", "ods", "xls"]);
        }
    }
    if matches!(from.as_str(), "doc" | "docx" | "odt") && soffice {
        push_targets(&mut out, &from, &["pdf", "docx", "odt", "txt", "html", "rtf"]);
    }
    if matches!(from.as_str(), "ppt" | "pptx" | "odp") && soffice {
        push_targets(&mut out, &from, &["pdf", "pptx", "odp", "html"]);
    }
    if from == "epub" {
        // EPUB is a ZIP of XHTML documents: TXT and HTML work natively, without LibreOffice.
        push_targets(&mut out, &from, &["txt", "html"]);
    }
    out
}

pub fn build(settings: &Settings) -> Capabilities {
    build_with(settings, &deps::resolve(settings))
}

pub fn build_with(settings: &Settings, deps: &Dependencies) -> Capabilities {
    let _ = settings;
    let engines = engine_info_from(deps);
    let ffmpeg = engines.ffmpeg_available;
    let soffice = engines.libreoffice_available;

    let mut conversions: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let all_exts: Vec<&str> = IMAGE_EXTS
        .iter()
        .chain(AUDIO_EXTS.iter())
        .chain(VIDEO_EXTS.iter())
        .chain(DOC_EXTS.iter())
        .chain(SHEET_EXTS.iter())
        .chain(SLIDE_EXTS.iter())
        .chain(EBOOK_EXTS.iter())
        .copied()
        .chain(["pdf"].into_iter())
        .collect();
    for ext in all_exts {
        if conversions.contains_key(ext) {
            continue;
        }
        let targets = convert_targets(ext, ffmpeg, soffice);
        if !targets.is_empty() {
            conversions.insert(ext.to_string(), targets);
        }
    }

    let mut optimize_kinds = vec!["image".to_string(), "pdf".to_string()];
    let mut enhance_kinds = vec!["image".to_string()];
    if ffmpeg {
        optimize_kinds.push("audio".into());
        optimize_kinds.push("video".into());
        enhance_kinds.push("audio".into());
        enhance_kinds.push("video".into());
    }

    Capabilities {
        engines,
        conversions,
        optimize_kinds,
        enhance_kinds,
        padding_supported: true,
        archive_create_formats: CREATE_FORMATS.iter().map(|s| s.to_string()).collect(),
        archive_extract_formats: EXTRACT_FORMATS.iter().map(|s| s.to_string()).collect(),
        image_encode_targets: ENCODE_EXTS.iter().filter(|e| **e != "jpeg").map(|s| s.to_string()).collect(),
        audio_targets: if ffmpeg { AUDIO_TARGETS.iter().map(|s| s.to_string()).collect() } else { Vec::new() },
        video_targets: if ffmpeg { VIDEO_TARGETS.iter().map(|s| s.to_string()).collect() } else { Vec::new() },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_respect_engine_availability() {
        let no_engine = convert_targets("mp3", false, false);
        assert!(no_engine.is_empty());
        let with_ffmpeg = convert_targets("mp3", true, false);
        assert!(with_ffmpeg.contains(&"wav".to_string()));
        assert!(!with_ffmpeg.contains(&"mp3".to_string()));
        let image = convert_targets("jpeg", false, false);
        assert!(image.contains(&"png".to_string()));
        assert!(!image.contains(&"jpg".to_string()));
        let pdf = convert_targets("pdf", false, false);
        assert_eq!(pdf, vec!["txt".to_string()]);
        let docx = convert_targets("docx", false, false);
        assert!(docx.is_empty());
        let docx_lo = convert_targets("docx", false, true);
        assert!(docx_lo.contains(&"pdf".to_string()));
    }
}
