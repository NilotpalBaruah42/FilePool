//! Operation orchestrator. Runs one operation synchronously and returns what it produced.
//! The queue calls this from its worker threads.

use crate::archive;
use crate::capabilities;
use crate::config::{resolve_temp_dir, Settings};
use crate::docs;
use crate::deps::{self, Dependencies};
use crate::error::{AppError, AppResult};
use crate::image_ops;
use crate::libreoffice;
use crate::media;
use crate::types::{ext_of, kind_from_ext, ArchiveCreateParams, ArchiveExtractParams, ArchiveLimits, ArchiveTestParams, ConvertParams, EnhanceParams, FileKind, Operation, OptimizeParams, Progress};
use crate::util::{ensure_parent, paths_equal, safe_output_path, unique_output_path, CancelToken};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Default)]
pub struct OpOutcome {
    pub outputs: Vec<PathBuf>,
    pub message: Option<String>,
}

fn dir_has_files(dir: &Path) -> bool {
    fs::read_dir(dir).map(|mut it| it.next().is_some()).unwrap_or(false)
}

fn default_base_dir(input: &Path, output_dir: Option<&Path>, settings: &Settings) -> AppResult<PathBuf> {
    if let Some(d) = output_dir {
        if !d.as_os_str().is_empty() {
            fs::create_dir_all(d)?;
            return Ok(d.to_path_buf());
        }
    }
    let configured = settings.file_handling.default_output_dir.trim();
    if !configured.is_empty() {
        let d = PathBuf::from(configured);
        fs::create_dir_all(&d)?;
        return Ok(d);
    }
    let parent = input.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    Ok(parent)
}

fn convert_output_path(dir: &Path, input: &Path, ext: &str, settings: &Settings, overwrite: bool) -> PathBuf {
    let suffix = settings.workspaces.converter.naming_suffix.trim();
    if suffix.is_empty() {
        return safe_output_path(dir, input, ext, overwrite);
    }
    let base = input.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "output".into());
    let stem = format!("{base}{suffix}");
    let candidate = dir.join(format!("{stem}.{ext}"));
    let same = paths_equal(&candidate, input);
    unique_output_path(dir, &stem, ext, overwrite && !same)
}

fn update_recent_size(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// Runs an operation for one job. `inputs` is a single file for most operations and a list
/// of files/folders for archive creation.
pub fn execute(
    operation: &Operation,
    inputs: &[PathBuf],
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    app_dir: &Path,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    let deps = deps::resolve(settings);
    execute_with(operation, inputs, output_dir, overwrite, settings, app_dir, &deps, cancel, progress)
}

/// Same as `execute`, with an explicit dependency set. Tests use this to run with
/// dependencies missing or with a specific backend.
#[allow(clippy::too_many_arguments)]
pub fn execute_with(
    operation: &Operation,
    inputs: &[PathBuf],
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    app_dir: &Path,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    cancel.check()?;
    if inputs.is_empty() {
        return Err(AppError::msg("No input files were given"));
    }
    for p in inputs {
        if !p.exists() {
            return Err(AppError::msg(format!("Input file not found: {}", p.display())));
        }
    }
    match operation {
        Operation::Convert(p) => op_convert(p, &inputs[0], output_dir, overwrite, settings, app_dir, deps, cancel, progress),
        Operation::Optimize(p) => op_optimize(p, &inputs[0], output_dir, overwrite, settings, app_dir, deps, cancel, progress),
        Operation::Enhance(p) => op_enhance(p, &inputs[0], output_dir, overwrite, settings, app_dir, deps, cancel, progress),
        Operation::ArchiveCreate(p) => op_archive_create(p, inputs, output_dir, overwrite, settings, cancel, progress),
        Operation::ArchiveExtract(p) => op_archive_extract(p, &inputs[0], output_dir, overwrite, settings, deps, cancel, progress),
        Operation::ArchiveTest(p) => op_archive_test(p, &inputs[0], settings, deps, cancel, progress),
    }
}

// ---------------------------------------------------------------------------
// Convert
// ---------------------------------------------------------------------------

fn op_convert(
    params: &ConvertParams,
    input: &Path,
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    app_dir: &Path,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    if input.is_dir() {
        return Err(AppError::msg("Folders cannot be converted. Select files, or use Archive Manager to pack a folder."));
    }
    let target = params.target.trim().to_lowercase();
    if target.is_empty() || !target.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(AppError::msg("Invalid target format"));
    }
    let from = ext_of(input);
    let has_ffmpeg = deps.ffmpeg.is_some();
    let has_lo = deps.libreoffice.is_some();
    let targets = capabilities::convert_targets(&from, has_ffmpeg, has_lo);
    if !targets.contains(&target) {
        let reason = if from.is_empty() {
            "The file has no extension, so its type is unknown.".to_string()
        } else if matches!(kind_from_ext(&from), FileKind::Audio | FileKind::Video) && !has_ffmpeg {
            deps::ffmpeg_missing_message()
        } else if matches!(kind_from_ext(&from), FileKind::Document | FileKind::Presentation | FileKind::Spreadsheet | FileKind::Ebook) && !has_lo {
            deps::libreoffice_missing_message()
        } else {
            format!("Converting .{from} to .{target} is not supported.")
        };
        return Err(AppError::msg(reason));
    }
    let overwrite = overwrite || settings.file_handling.overwrite_existing;
    let dir = default_base_dir(input, output_dir, settings)?;
    let out = convert_output_path(&dir, input, &target, settings, overwrite);
    ensure_parent(&out)?;
    if paths_equal(&out, input) {
        return Err(AppError::msg("The output path is the same as the input file. Choose another output folder or format."));
    }
    let result = (|| -> AppResult<()> {
        let kind = kind_from_ext(&from);
        if kind == FileKind::Image {
            image_ops::convert(input, &out, &target, settings.conversion.image_quality, cancel)
        } else if kind == FileKind::Audio {
            let ff = deps.require_ffmpeg()?;
            media::verify_tool(ff)?;
            let probe = media::probe(ff, input);
            media::convert_audio(ff, input, &out, &target, settings.conversion.audio_bitrate_kbps, probe.duration, cancel, progress)
        } else if kind == FileKind::Video {
            let ff = deps.require_ffmpeg()?;
            media::verify_tool(ff)?;
            let probe = media::probe(ff, input);
            media::convert_video(ff, input, &out, &target, settings.conversion.video_crf, 160, probe.duration, cancel, progress)
        } else if docs::native_supports(&from, &target) {
            docs::convert_native(input, &out, &target, cancel)
        } else {
            let so = deps.require_libreoffice()?;
            let temp_root = resolve_temp_dir(app_dir, settings);
            fs::create_dir_all(&temp_root)?;
            libreoffice::convert(so, input, &out, &target, &temp_root, cancel)
        }
    })();
    match result {
        Ok(()) => {
            progress(Progress::fraction(1.0));
            Ok(OpOutcome { outputs: vec![out], message: None })
        }
        Err(e) => {
            let _ = fs::remove_file(&out);
            Err(e)
        }
    }
}

// ---------------------------------------------------------------------------
// Optimize
// ---------------------------------------------------------------------------

fn op_optimize(
    params: &OptimizeParams,
    input: &Path,
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    app_dir: &Path,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    if input.is_dir() {
        return Err(AppError::msg("Folders cannot be optimized"));
    }
    let from = ext_of(input);
    let kind = kind_from_ext(&from);
    let ffmpeg = deps.ffmpeg.as_ref();
    let _ = app_dir;
    let overwrite = overwrite || settings.file_handling.overwrite_existing;
    let dir = default_base_dir(input, output_dir, settings)?;

    match kind {
        FileKind::Image => {
            let out_ext = if image_ops::ENCODE_EXTS.contains(&from.as_str()) { from.as_str() } else { "png" };
            let out = safe_output_path(&dir, input, out_ext, overwrite);
            if paths_equal(&out, input) {
                return Err(AppError::msg("The output path is the same as the input file."));
            }
            let preset = params.preset.as_str();
            let quality = params.image_quality.unwrap_or(match preset {
                "max_quality" => 92,
                "max_compression" => 62,
                "custom" => settings.compression.image_quality,
                _ => settings.compression.image_quality.min(82),
            });
            let scale = params.image_scale_percent.or(match preset {
                "max_compression" => Some(75),
                _ => None,
            });
            let res = image_ops::optimize(input, &out, quality, scale, cancel);
            finish_size_check(res, &out, input, "Optimizing", cancel)
        }
        FileKind::Pdf => {
            let out = safe_output_path(&dir, input, "pdf", overwrite);
            if paths_equal(&out, input) {
                return Err(AppError::msg("The output path is the same as the input file."));
            }
            let remove_meta = params.pdf_remove_metadata.unwrap_or(settings.compression.pdf_remove_metadata);
            let res = docs::optimize_pdf(input, &out, remove_meta, cancel);
            finish_size_check(res, &out, input, "Optimizing", cancel)
        }
        FileKind::Audio => {
            let ff = ffmpeg.ok_or_else(|| AppError::msg(deps::ffmpeg_missing_message()))?;
            media::verify_tool(ff)?;
            if matches!(from.as_str(), "wav" | "flac") {
                return Err(AppError::msg("WAV and FLAC are already lossless and cannot be made smaller by re-encoding. Convert the file to MP3 or OGG instead."));
            }
            let out = safe_output_path(&dir, input, &from, overwrite);
            if paths_equal(&out, input) {
                return Err(AppError::msg("The output path is the same as the input file."));
            }
            let bitrate = params.audio_bitrate_kbps.unwrap_or(match params.preset.as_str() {
                "max_quality" => 192,
                "max_compression" => 96,
                "custom" => settings.compression.audio_bitrate_kbps,
                _ => settings.compression.audio_bitrate_kbps,
            });
            let probe = media::probe(ff, input);
            let before = fs::metadata(input).map(|m| m.len()).unwrap_or(0);
            let res = media::convert_audio(ff, input, &out, &from, bitrate, probe.duration, cancel, progress);
            res?;
            let after = fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
            if after >= before {
                let _ = fs::remove_file(&out);
                return Err(AppError::msg(format!(
                    "Optimizing would not make this file smaller ({} → {} bytes). Try a lower bitrate or the Convert tool with another format. The original is untouched.",
                    before, after
                )));
            }
            progress(Progress::fraction(1.0));
            Ok(OpOutcome { outputs: vec![out], message: Some(format!("{} → {} bytes", before, after)) })
        }
        FileKind::Video => {
            let ff = ffmpeg.ok_or_else(|| AppError::msg(deps::ffmpeg_missing_message()))?;
            media::verify_tool(ff)?;
            let out_ext = if media::VIDEO_TARGETS.contains(&from.as_str()) { from.as_str() } else { "mp4" };
            let out = safe_output_path(&dir, input, out_ext, overwrite);
            if paths_equal(&out, input) {
                return Err(AppError::msg("The output path is the same as the input file."));
            }
            let preset = params.preset.as_str();
            let crf = params.video_crf.unwrap_or(match preset {
                "max_quality" => 24,
                "max_compression" => 34,
                "custom" => settings.compression.video_crf,
                _ => settings.compression.video_crf,
            });
            let speed = params.video_preset.clone().unwrap_or_else(|| match preset {
                "max_quality" => "slow".into(),
                "max_compression" => "fast".into(),
                _ => "medium".into(),
            });
            let max_height = params.video_max_height.or(match preset {
                "max_compression" => Some(720),
                _ => None,
            });
            let audio_kbps = params.audio_bitrate_kbps.unwrap_or(settings.compression.audio_bitrate_kbps);
            let probe = media::probe(ff, input);
            let before = fs::metadata(input).map(|m| m.len()).unwrap_or(0);
            media::reencode_video(ff, input, &out, out_ext, Some(crf), None, &speed, max_height, params.video_max_fps, audio_kbps, probe.duration, cancel, progress)?;
            let after = fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
            if after >= before {
                let _ = fs::remove_file(&out);
                return Err(AppError::msg(format!(
                    "Optimizing would not make this file smaller ({} → {} bytes). Try Max compression or a higher CRF. The original is untouched.",
                    before, after
                )));
            }
            progress(Progress::fraction(1.0));
            Ok(OpOutcome { outputs: vec![out], message: Some(format!("{} → {} bytes", before, after)) })
        }
        _ => Err(AppError::msg(format!(
            "Optimization is not supported for .{from} files. It works for images, PDF documents, audio and video."
        ))),
    }
}

fn finish_size_check(res: AppResult<(u64, u64)>, out: &Path, input: &Path, verb: &str, cancel: &CancelToken) -> AppResult<OpOutcome> {
    cancel.check()?;
    match res {
        Ok((before, after)) => {
            if after >= before {
                let _ = fs::remove_file(out);
                return Err(AppError::msg(format!(
                    "{verb} would not make this file smaller ({} → {} bytes). Try a lower quality or a smaller scale. The original file {} is untouched.",
                    before,
                    after,
                    input.display()
                )));
            }
            Ok(OpOutcome { outputs: vec![out.to_path_buf()], message: Some(format!("{} → {} bytes", before, after)) })
        }
        Err(e) => {
            let _ = fs::remove_file(out);
            Err(e)
        }
    }
}

// ---------------------------------------------------------------------------
// Enhance / expand
// ---------------------------------------------------------------------------

fn op_enhance(
    params: &EnhanceParams,
    input: &Path,
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    app_dir: &Path,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    if input.is_dir() {
        return Err(AppError::msg("Folders cannot be enhanced"));
    }
    let from = ext_of(input);
    let kind = kind_from_ext(&from);
    let mode = if params.mode.is_empty() { settings.enhancement.mode.as_str() } else { params.mode.as_str() };
    let ffmpeg = deps.ffmpeg.as_ref();
    let _ = app_dir;
    let overwrite = overwrite || settings.file_handling.overwrite_existing;
    let dir = default_base_dir(input, output_dir, settings)?;

    // Padding works for any file type, but it is clearly labelled as artificial.
    if mode == "padding" {
        let target_bytes = params
            .target_bytes
            .unwrap_or_else(|| (settings.enhancement.target_size_mb * 1024.0 * 1024.0).round() as u64);
        let out = safe_output_path(&dir, input, &from, overwrite);
        if paths_equal(&out, input) {
            return Err(AppError::msg("The output path is the same as the input file."));
        }
        let current = fs::metadata(input)?.len();
        if target_bytes <= current {
            return Err(AppError::msg(format!(
                "The target size ({} bytes) must be larger than the file ({} bytes). Padding can only add data; it cannot shrink or change a file.",
                target_bytes, current
            )));
        }
        let label = "Artificial padding - this data is not image, audio or video content and does not improve quality";
        let added = image_ops::enhance_padding(input, &out, target_bytes, label)?;
        progress(Progress::fraction(1.0));
        return Ok(OpOutcome {
            outputs: vec![out],
            message: Some(format!("Added {added} bytes of labelled padding. The original content is unchanged.")),
        });
    }

    if mode == "size" {
        let target_bytes = params
            .target_bytes
            .unwrap_or_else(|| (settings.enhancement.target_size_mb * 1024.0 * 1024.0).round() as u64);
        if target_bytes == 0 {
            return Err(AppError::msg("The target size must be larger than 0"));
        }
        match kind {
            FileKind::Image => {
                let out_ext = if image_ops::ENCODE_EXTS.contains(&from.as_str()) { from.as_str() } else { "png" };
                let out = safe_output_path(&dir, input, out_ext, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let res = image_ops::enhance_size(input, &out, target_bytes, settings.enhancement.image_quality, cancel);
                match res {
                    Ok(()) => {
                        let reached = update_recent_size(&out);
                        Ok(OpOutcome {
                            outputs: vec![out],
                            message: Some(format!("Reached {} bytes with real image data.", reached)),
                        })
                    }
                    Err(e) => {
                        let _ = fs::remove_file(&out);
                        Err(e)
                    }
                }
            }
            FileKind::Audio => {
                let ff = ffmpeg.ok_or_else(|| AppError::msg(deps::ffmpeg_missing_message()))?;
                media::verify_tool(ff)?;
                if matches!(from.as_str(), "wav" | "flac") {
                    return Err(AppError::msg("WAV and FLAC are lossless, so a target size cannot be met by encoding. Use Padding mode instead, or convert to MP3."));
                }
                let probe = media::probe(ff, input);
                let duration = probe.duration.ok_or_else(|| AppError::msg("Cannot read the duration of this audio file"))?;
                let kbps = media::bitrate_for_target(target_bytes, duration);
                if kbps < 32.0 || kbps > 320.0 {
                    return Err(AppError::msg(format!(
                        "The target size needs a bitrate of {:.0} kbps, which is outside the supported range (32-320 kbps) for this audio length. Choose another target or use Padding mode.",
                        kbps
                    )));
                }
                let out = safe_output_path(&dir, input, &from, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let res = media::convert_audio(ff, input, &out, &from, kbps.round() as u32, Some(duration), cancel, progress);
                finish_reach(res, &out, target_bytes)
            }
            FileKind::Video => {
                let ff = ffmpeg.ok_or_else(|| AppError::msg(deps::ffmpeg_missing_message()))?;
                media::verify_tool(ff)?;
                let probe = media::probe(ff, input);
                let duration = probe.duration.ok_or_else(|| AppError::msg("Cannot read the duration of this video"))?;
                let (v_kbps, a_kbps) = media::video_size_target_kbps(target_bytes, duration)?;
                let out_ext = if media::VIDEO_TARGETS.contains(&from.as_str()) { from.as_str() } else { "mp4" };
                let out = safe_output_path(&dir, input, out_ext, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let res = media::reencode_video(ff, input, &out, out_ext, None, Some(v_kbps), "medium", None, None, a_kbps, Some(duration), cancel, progress);
                finish_reach(res, &out, target_bytes)
            }
            _ => Err(AppError::msg(format!(
                "Size enhancement with real data is supported for images, audio and video. For .{from} files use Padding mode, which adds labelled padding."
            ))),
        }
    } else if mode == "quality" {
        match kind {
            FileKind::Image => {
                let out_ext = if image_ops::ENCODE_EXTS.contains(&from.as_str()) { from.as_str() } else { "png" };
                let out = safe_output_path(&dir, input, out_ext, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let scale = params.scale_percent.unwrap_or(settings.enhancement.scale_percent);
                let filter = params.filter.as_deref().unwrap_or(&settings.enhancement.filter);
                let quality = params.image_quality.unwrap_or(settings.enhancement.image_quality);
                let res = image_ops::enhance_quality(input, &out, scale, Some(filter), quality, cancel);
                match res {
                    Ok(()) => {
                        progress(Progress::fraction(1.0));
                        Ok(OpOutcome {
                            outputs: vec![out],
                            message: Some("Upscaled with real resampling (no AI-generated details).".into()),
                        })
                    }
                    Err(e) => {
                        let _ = fs::remove_file(&out);
                        Err(e)
                    }
                }
            }
            FileKind::Video => {
                let ff = deps.require_ffmpeg()?;
                media::verify_tool(ff)?;
                let out_ext = if media::VIDEO_TARGETS.contains(&from.as_str()) { from.as_str() } else { "mp4" };
                let out = safe_output_path(&dir, input, out_ext, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let probe = media::probe(ff, input);
                let crf = params.video_crf.unwrap_or(settings.enhancement.video_crf);
                let audio_kbps = params.audio_bitrate_kbps.unwrap_or(settings.enhancement.audio_bitrate_kbps.min(320));
                media::reencode_video(ff, input, &out, out_ext, Some(crf), None, "slow", None, params.video_fps, audio_kbps, probe.duration, cancel, progress)?;
                progress(Progress::fraction(1.0));
                Ok(OpOutcome {
                    outputs: vec![out],
                    message: Some("High-quality re-encode at a lower CRF. Details lost in the original cannot be restored.".into()),
                })
            }
            FileKind::Audio => {
                let ff = deps.require_ffmpeg()?;
                media::verify_tool(ff)?;
                if matches!(from.as_str(), "wav" | "flac") {
                    return Err(AppError::msg("WAV and FLAC are already lossless. Choose another file, or use Size target/Padding to make the file larger."));
                }
                let out = safe_output_path(&dir, input, &from, overwrite);
                if paths_equal(&out, input) {
                    return Err(AppError::msg("The output path is the same as the input file."));
                }
                let probe = media::probe(ff, input);
                let bitrate = settings.enhancement.audio_bitrate_kbps.min(320);
                media::convert_audio(ff, input, &out, &from, bitrate, probe.duration, cancel, progress)?;
                progress(Progress::fraction(1.0));
                Ok(OpOutcome {
                    outputs: vec![out],
                    message: Some("Re-encoded at a high bitrate. Details lost in the original cannot be restored.".into()),
                })
            }
            _ => Err(AppError::msg(format!(
                "Quality enhancement is for images, audio and video. For .{from} files use Padding mode or Size target."
            ))),
        }
    } else {
        Err(AppError::msg(format!("Unknown enhancement mode: {mode}")))
    }
}

fn finish_reach(res: AppResult<()>, out: &Path, target_bytes: u64) -> AppResult<OpOutcome> {
    match res {
        Ok(()) => {
            let after = fs::metadata(out).map(|m| m.len()).unwrap_or(0);
            let diff = (after as f64 - target_bytes as f64).abs() / target_bytes.max(1) as f64;
            let note = if diff > 0.15 {
                format!("Reached {} bytes for a target of {} bytes (codec limits).", after, target_bytes)
            } else {
                format!("Reached {} bytes for a target of {} bytes.", after, target_bytes)
            };
            Ok(OpOutcome { outputs: vec![out.to_path_buf()], message: Some(note) })
        }
        Err(e) => {
            let _ = fs::remove_file(out);
            Err(e)
        }
    }
}

// ---------------------------------------------------------------------------
// Archives
// ---------------------------------------------------------------------------

fn sanitize_archive_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && (*c as u32) >= 32)
        .collect();
    cleaned.trim().trim_end_matches(['.', ' ']).to_string()
}

fn op_archive_create(
    params: &ArchiveCreateParams,
    inputs: &[PathBuf],
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    let format = params.format.trim().to_lowercase();
    if !archive::CREATE_FORMATS.contains(&format.as_str()) {
        return Err(AppError::msg(format!("Creating .{format} archives is not supported. Supported formats: {}", archive::CREATE_FORMATS.join(", "))));
    }
    if format == "rar" {
        return Err(AppError::msg("RAR archives cannot be created. RAR is extraction-only."));
    }
    let overwrite = overwrite || settings.file_handling.overwrite_existing;
    let first = &inputs[0];
    let dir = default_base_dir(first, output_dir, settings)?;

    let mut name = sanitize_archive_name(params.archive_name.as_deref().unwrap_or(""));
    if name.is_empty() {
        name = if inputs.len() == 1 {
            archive::archive_stem(first)
        } else {
            first
                .parent()
                .and_then(|p| p.file_name())
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "archive".into())
        };
        name = sanitize_archive_name(&name);
        if name.is_empty() {
            name = "archive".into();
        }
    }
    let suffix = format!(".{format}");
    if name.to_lowercase().ends_with(&suffix) && name.len() > suffix.len() {
        name.truncate(name.len() - suffix.len());
    }
    let out = unique_output_path(&dir, &name, &format, overwrite);
    ensure_parent(&out)?;
    let level = params.level.unwrap_or(settings.archive.compression_level);
    let password = params.password.as_deref().filter(|p| !p.is_empty());
    let res = archive::create(&format, inputs, &out, password, level, cancel, progress);
    match res {
        Ok(()) => {
            progress(Progress::fraction(1.0));
            Ok(OpOutcome {
                outputs: vec![out],
                message: None,
            })
        }
        Err(e) => {
            let _ = fs::remove_file(&out);
            Err(e)
        }
    }
}

fn limits_from_settings(settings: &Settings) -> ArchiveLimits {
    let a = &settings.archive;
    ArchiveLimits {
        max_entries: a.max_entries,
        max_total_bytes: a.max_total_mb.saturating_mul(1024 * 1024),
        max_ratio: a.max_ratio,
        max_depth: a.max_depth,
        max_memory_kb: 512 * 1024,
    }
}

fn op_archive_extract(
    params: &ArchiveExtractParams,
    input: &Path,
    output_dir: Option<&Path>,
    overwrite: bool,
    settings: &Settings,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    if input.is_dir() {
        return Err(AppError::msg("Select an archive file, not a folder"));
    }
    let format = archive::detect_format(input)
        .ok_or_else(|| AppError::msg(format!("{} is not a supported archive", input.display())))?;
    let _ = format;
    let overwrite = overwrite || settings.archive.overwrite;
    let dest = if let Some(d) = params.destination.as_ref().filter(|d| !d.as_os_str().is_empty()) {
        d.clone()
    } else {
        let base = default_base_dir(input, output_dir, settings)?;
        let subfolder = params.subfolder || settings.archive.extract_mode == "subfolder";
        if subfolder {
            let stem = archive::archive_stem(input);
            let candidate = base.join(&stem);
            if candidate.exists() && dir_has_files(&candidate) {
                let mut n = 1u32;
                loop {
                    let next = base.join(format!("{stem} ({n})"));
                    if !next.exists() {
                        break next;
                    }
                    n += 1;
                }
            } else {
                candidate
            }
        } else {
            base
        }
    };
    let limits = limits_from_settings(settings);
    let password = params.password.as_deref().filter(|p| !p.is_empty());
    let summary = archive::extract(input, &dest, password, &limits, overwrite, cancel, progress, deps.sevenzip.as_ref())?;
    let mut msg = format!(
        "Extracted {} file(s) ({} bytes) into {}.",
        summary.files,
        summary.bytes,
        summary.output_dir
    );
    if !summary.skipped.is_empty() {
        msg.push_str(&format!(" Skipped {} item(s): {}", summary.skipped.len(), summary.skipped.join("; ")));
    }
    progress(Progress::fraction(1.0));
    Ok(OpOutcome { outputs: vec![dest], message: Some(msg) })
}

fn op_archive_test(
    params: &ArchiveTestParams,
    input: &Path,
    settings: &Settings,
    deps: &Dependencies,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<OpOutcome> {
    let _ = settings;
    if input.is_dir() {
        return Err(AppError::msg("Select an archive file, not a folder"));
    }
    archive::detect_format(input).ok_or_else(|| AppError::msg(format!("{} is not a supported archive", input.display())))?;
    let password = params.password.as_deref().filter(|p| !p.is_empty());
    let count = archive::list(input, password).map(|i| i.entry_count).unwrap_or(0);
    archive::test(input, password, cancel, progress, deps.sevenzip.as_ref())?;
    progress(Progress::fraction(1.0));
    Ok(OpOutcome {
        outputs: Vec::new(),
        message: Some(format!("Archive is valid ({} entries checked).", count)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("filepool_ops_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn convert_txt_to_pdf_uses_native_engine() {
        let dir = temp_dir("convert");
        let input = dir.join("note.txt");
        fs::write(&input, "Hello FilePool\nSecond line\n").unwrap();
        let settings = Settings::default();
        let cancel = CancelToken::new();
        let mut noop = |_p: Progress| {};
        let out = execute(
            &Operation::Convert(ConvertParams { target: "pdf".into() }),
            &[input.clone()],
            Some(&dir),
            false,
            &settings,
            &dir,
            &cancel,
            &mut noop,
        )
        .unwrap();
        assert_eq!(out.outputs.len(), 1);
        assert!(out.outputs[0].exists());
        assert_eq!(out.outputs[0].extension().unwrap(), "pdf");
        // The original is untouched.
        assert!(input.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn convert_rejects_unknown_target_and_never_overwrites_original() {
        let dir = temp_dir("reject");
        let input = dir.join("note.txt");
        fs::write(&input, "Hello").unwrap();
        let settings = Settings::default();
        let cancel = CancelToken::new();
        let mut noop = |_p: Progress| {};
        let err = execute(
            &Operation::Convert(ConvertParams { target: "mp3".into() }),
            &[input.clone()],
            Some(&dir),
            false,
            &settings,
            &dir,
            &cancel,
            &mut noop,
        )
        .unwrap_err();
        assert!(err.to_string().contains("not supported") || err.to_string().contains("LibreOffice") || err.to_string().contains("FFmpeg"));
        // Same-format conversion does not overwrite the input.
        let err2 = execute(
            &Operation::Convert(ConvertParams { target: "txt".into() }),
            &[input.clone()],
            Some(&dir),
            true,
            &settings,
            &dir,
            &cancel,
            &mut noop,
        );
        // txt -> txt is excluded from targets, so this is rejected too.
        assert!(err2.is_err());
        assert_eq!(fs::read_to_string(&input).unwrap(), "Hello");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn archive_create_then_extract_roundtrip() {
        let dir = temp_dir("archive");
        let src = dir.join("files");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("a.txt"), "alpha").unwrap();
        fs::write(src.join("b.txt"), "beta beta beta").unwrap();
        let settings = Settings::default();
        let cancel = CancelToken::new();
        let mut noop = |_p: Progress| {};
        let out = execute(
            &Operation::ArchiveCreate(ArchiveCreateParams { format: "zip".into(), password: None, level: Some(6), archive_name: Some("pack".into()) }),
            &[src.join("a.txt"), src.join("b.txt")],
            Some(&dir),
            false,
            &settings,
            &dir,
            &cancel,
            &mut noop,
        )
        .unwrap();
        let zip_path = out.outputs[0].clone();
        assert_eq!(zip_path.file_name().unwrap(), "pack.zip");
        let dest = dir.join("unpacked");
        let ext = execute_with(
            &Operation::ArchiveExtract(ArchiveExtractParams { password: None, destination: Some(dest.clone()), subfolder: false, limits: ArchiveLimits::default() }),
            &[zip_path],
            None,
            false,
            &settings,
            &dir,
            &deps::detect(&settings, &deps::DetectOptions::none()),
            &cancel,
            &mut noop,
        )
        .unwrap();
        assert!(ext.outputs[0].join("a.txt").exists());
        assert_eq!(fs::read_to_string(dest.join("b.txt")).unwrap(), "beta beta beta");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn padding_is_reported_and_keeps_original() {
        let dir = temp_dir("pad");
        let input = dir.join("data.txt");
        fs::write(&input, "hello").unwrap();
        let settings = Settings::default();
        let cancel = CancelToken::new();
        let mut noop = |_p: Progress| {};
        let out = execute(
            &Operation::Enhance(EnhanceParams { mode: "padding".into(), target_bytes: Some(4096), ..Default::default() }),
            &[input.clone()],
            Some(&dir),
            false,
            &settings,
            &dir,
            &cancel,
            &mut noop,
        )
        .unwrap();
        let padded = &out.outputs[0];
        assert_eq!(fs::metadata(padded).unwrap().len(), 4096);
        assert!(out.message.unwrap().contains("padding"));
        assert_eq!(fs::read_to_string(&input).unwrap(), "hello");
        let data = fs::read(padded).unwrap();
        assert!(data.starts_with(b"hello"));
        let _ = fs::remove_dir_all(&dir);
    }
}
