//! FFmpeg adapter. FFmpeg is resolved by `deps` (bundled, configured, PATH). This module only
//! builds arguments, runs FFmpeg with progress and cancellation, and verifies the output.

use crate::deps::{self, FfmpegTool};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::CancelToken;
use regex::Regex;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub const AUDIO_TARGETS: &[&str] = &["mp3", "wav", "flac", "ogg", "aac", "m4a"];
pub const VIDEO_TARGETS: &[&str] = &["mp4", "mkv", "mov", "avi", "webm"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MediaKind {
    Audio,
    Video,
}

fn check_input(input: &Path) -> AppResult<()> {
    let meta = std::fs::metadata(input).map_err(|e| AppError::msg(format!("Cannot read the input file {}: {e}", input.display())))?;
    if !meta.is_file() {
        return Err(AppError::msg(format!("The input is not a file: {}", input.display())));
    }
    if meta.len() == 0 {
        return Err(AppError::msg(format!("The input file is empty (0 bytes): {}", input.display())));
    }
    Ok(())
}

/// Confirms that the resolved FFmpeg still exists and answers `-version`.
pub fn verify_tool(ff: &FfmpegTool) -> AppResult<()> {
    if !ff.exe.is_file() {
        return Err(AppError::msg(format!(
            "FFmpeg was not found at {}. {}",
            ff.exe.display(),
            deps::ffmpeg_missing_message()
        )));
    }
    match deps::run_capture(&ff.exe, &["-version"], Duration::from_secs(15)) {
        Ok((true, text)) if text.contains("ffmpeg version") => Ok(()),
        Ok((_, text)) => Err(AppError::msg(format!(
            "FFmpeg at {} is not usable: {}",
            ff.exe.display(),
            text.lines().next().unwrap_or("no answer").trim()
        ))),
        Err(e) => Err(AppError::msg(format!("FFmpeg at {} is not usable: {e}", ff.exe.display()))),
    }
}

#[derive(Clone, Debug, Default)]
pub struct MediaProbe {
    pub duration: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub has_audio: bool,
    pub has_video: bool,
}

/// Reads duration and dimensions. Uses FFprobe when present, FFmpeg's input report otherwise.
pub fn probe(ff: &FfmpegTool, input: &Path) -> MediaProbe {
    if let Some(fp) = &ff.ffprobe {
        if let Some(p) = probe_ffprobe(fp, input) {
            if p.duration.is_some() || p.has_audio || p.has_video {
                return p;
            }
        }
    }
    probe_ffmpeg(ff, input)
}

fn probe_ffprobe(ffprobe: &Path, input: &Path) -> Option<MediaProbe> {
    let arg = input.to_string_lossy().to_string();
    let args = ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "default=noprint_wrappers=1", arg.as_str()];
    let (ok, text) = deps::run_capture(ffprobe, &args, Duration::from_secs(30)).ok()?;
    if !ok {
        return None;
    }
    let mut probe = MediaProbe::default();
    for line in text.lines() {
        let line = line.trim();
        if let Some(v) = line.strip_prefix("duration=") {
            if let Ok(d) = v.trim().parse::<f64>() {
                if d > 0.0 && d.is_finite() {
                    probe.duration = Some(d);
                }
            }
        } else if line == "codec_type=audio" {
            probe.has_audio = true;
        } else if line == "codec_type=video" {
            probe.has_video = true;
        } else if let Some(v) = line.strip_prefix("width=") {
            probe.width = v.trim().parse().ok();
        } else if let Some(v) = line.strip_prefix("height=") {
            probe.height = v.trim().parse().ok();
        }
    }
    Some(probe)
}

fn probe_ffmpeg(ff: &FfmpegTool, input: &Path) -> MediaProbe {
    let mut cmd = Command::new(&ff.exe);
    cmd.arg("-hide_banner").arg("-i").arg(input).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    deps::hide_window(&mut cmd);
    let out = match cmd.output() {
        Ok(o) => o,
        Err(_) => return MediaProbe::default(),
    };
    let text = String::from_utf8_lossy(&out.stderr);
    parse_probe(&text)
}

fn parse_probe(text: &str) -> MediaProbe {
    let mut probe = MediaProbe::default();
    if let Ok(re) = Regex::new(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)") {
        if let Some(c) = re.captures(text) {
            let h: f64 = c[1].parse().unwrap_or(0.0);
            let m: f64 = c[2].parse().unwrap_or(0.0);
            let s: f64 = c[3].parse().unwrap_or(0.0);
            let total = h * 3600.0 + m * 60.0 + s;
            if total > 0.0 {
                probe.duration = Some(total);
            }
        }
    }
    if let Ok(re) = Regex::new(r"Video:.*?(\d{2,5})x(\d{2,5})") {
        if let Some(c) = re.captures(text) {
            probe.width = c[1].parse().ok();
            probe.height = c[2].parse().ok();
        }
    }
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("Stream #") {
            if rest.contains(": Audio:") {
                probe.has_audio = true;
            } else if rest.contains(": Video:") {
                probe.has_video = true;
            }
        }
    }
    probe
}

fn push_all(args: &mut Vec<String>, items: &[&str]) {
    for s in items {
        args.push((*s).to_string());
    }
}

/// Checks that FFmpeg really wrote a usable media file. Removes nothing here; the caller cleans up.
pub fn verify_output(ff: &FfmpegTool, output: &Path, kind: MediaKind) -> AppResult<()> {
    let meta = std::fs::metadata(output)
        .map_err(|_| AppError::msg("FFmpeg reported success, but the output file does not exist."))?;
    if meta.len() == 0 {
        return Err(AppError::msg("FFmpeg reported success, but the output file is empty (0 bytes)."));
    }
    if let Some(fp) = &ff.ffprobe {
        let arg = output.to_string_lossy().to_string();
        let args = ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name", "-of", "default=noprint_wrappers=1", arg.as_str()];
        match deps::run_capture(fp, &args, Duration::from_secs(30)) {
            Ok((true, text)) => {
                let has_stream = text.lines().any(|l| l.trim().starts_with("codec_type="));
                let has_codec = text.lines().any(|l| l.trim().starts_with("codec_name="));
                if !has_stream || !has_codec {
                    return Err(AppError::msg("FFmpeg wrote a file, but FFprobe finds no media stream in it. The output is not valid."));
                }
                let has_expected = match kind {
                    MediaKind::Audio => text.contains("codec_type=audio"),
                    MediaKind::Video => text.contains("codec_type=video"),
                };
                if !has_expected {
                    return Err(AppError::msg(format!(
                        "FFmpeg wrote a file, but it has no {} stream. The output is not valid.",
                        if kind == MediaKind::Audio { "audio" } else { "video" }
                    )));
                }
                Ok(())
            }
            Ok((false, text)) => Err(AppError::msg(format!(
                "FFmpeg wrote a file, but FFprobe cannot read it ({}). The output is not valid.",
                text.lines().next().unwrap_or("no details").trim()
            ))),
            Err(e) => Err(AppError::msg(format!("Cannot verify the output with FFprobe: {e}"))),
        }
    } else {
        // Without FFprobe, require a plausible size. The exit code and the size are the only checks.
        let min = match kind {
            MediaKind::Audio => 64,
            MediaKind::Video => 256,
        };
        if meta.len() < min {
            return Err(AppError::msg(format!(
                "FFmpeg wrote only {} bytes. The output is too small to be a valid media file.",
                meta.len()
            )));
        }
        Ok(())
    }
}

fn redact(msg: &str, password: Option<&str>) -> String {
    match password {
        Some(pw) if !pw.is_empty() => msg.replace(pw, "***"),
        _ => msg.to_string(),
    }
}

/// Runs ffmpeg with progress parsing and cancellation. Returns friendly error text on failure.
fn run_ffmpeg(
    ff: &FfmpegTool,
    args: &[String],
    duration: Option<f64>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let mut cmd = Command::new(&ff.exe);
    cmd.arg("-y").arg("-hide_banner").arg("-loglevel").arg("error").arg("-nostats").arg("-progress").arg("pipe:1");
    cmd.args(args);
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    deps::hide_window(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Cannot start FFmpeg ({}): {e}. {}", ff.exe.display(), deps::ffmpeg_missing_message())))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let micros = Arc::new(AtomicU64::new(0));
    let out_handle = stdout.map(|out| {
        let micros = Arc::clone(&micros);
        std::thread::spawn(move || {
            let reader = BufReader::new(out);
            for line in reader.lines().map_while(Result::ok) {
                if let Some(v) = line.strip_prefix("out_time_us=") {
                    if let Ok(n) = v.trim().parse::<u64>() {
                        micros.store(n, Ordering::Relaxed);
                    }
                }
            }
        })
    });
    let err_handle = stderr.map(|err| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let mut reader = BufReader::new(err);
            let _ = reader.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).to_string()
        })
    });

    let mut last_report = 0f32;
    let status = loop {
        if cancel.is_cancelled() {
            deps::kill_process_tree(&mut child);
            if let Some(h) = out_handle {
                let _ = h.join();
            }
            if let Some(h) = err_handle {
                let _ = h.join();
            }
            return Err(AppError::Cancelled);
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if let Some(d) = duration {
                    if d > 0.0 {
                        let secs = micros.load(Ordering::Relaxed) as f64 / 1_000_000.0;
                        let f = (secs / d).clamp(0.0, 0.99) as f32;
                        if f - last_report >= 0.01 {
                            last_report = f;
                            progress(Progress::fraction(f));
                        }
                    }
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(e) => {
                deps::kill_process_tree(&mut child);
                return Err(AppError::msg(format!("FFmpeg wait failed: {e}")));
            }
        }
    };
    if let Some(h) = out_handle {
        let _ = h.join();
    }
    let stderr_text = err_handle.and_then(|h| h.join().ok()).unwrap_or_default();
    if !status.success() {
        let tail: Vec<&str> = stderr_text.lines().filter(|l| !l.trim().is_empty()).rev().take(4).collect();
        let msg = tail.into_iter().rev().collect::<Vec<_>>().join(" | ");
        return Err(AppError::msg(format!(
            "FFmpeg failed (exit {}). {}",
            status.code().map(|c| c.to_string()).unwrap_or_else(|| "stopped".into()),
            if msg.is_empty() {
                "The input file may be damaged or use an unsupported codec.".to_string()
            } else {
                format!("The input file may be damaged or unsupported. FFmpeg says: {msg}")
            }
        )));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

fn audio_codec(target: &str) -> Option<&'static str> {
    match target {
        "mp3" => Some("libmp3lame"),
        "wav" => Some("pcm_s16le"),
        "flac" => Some("flac"),
        "ogg" => Some("libvorbis"),
        "aac" | "m4a" => Some("aac"),
        _ => None,
    }
}

fn video_audio_codec(target: &str) -> &'static str {
    match target {
        "webm" => "libopus",
        "avi" => "libmp3lame",
        _ => "aac",
    }
}

fn base_args(input: &Path) -> Vec<String> {
    vec!["-i".into(), input.to_string_lossy().to_string()]
}

/// Converts or re-encodes audio into the target container.
#[allow(clippy::too_many_arguments)]
pub fn convert_audio(
    ff: &FfmpegTool,
    input: &Path,
    output: &Path,
    target: &str,
    bitrate_kbps: u32,
    duration: Option<f64>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    check_input(input)?;
    let codec = audio_codec(target).ok_or_else(|| AppError::msg(format!("Unsupported audio target: {target}")))?;
    let mut args = base_args(input);
    push_all(&mut args, &["-vn", "-map_metadata", "0", "-c:a", codec]);
    if matches!(target, "mp3" | "ogg" | "aac" | "m4a") {
        args.push("-b:a".into());
        args.push(format!("{}k", bitrate_kbps.clamp(32, 320)));
    }
    args.push(output.to_string_lossy().to_string());
    run_ffmpeg(ff, &args, duration, cancel, progress)?;
    verify_output(ff, output, MediaKind::Audio)
}

/// Converts a video into the target container with H.264 (or VP9 for WebM).
#[allow(clippy::too_many_arguments)]
pub fn convert_video(
    ff: &FfmpegTool,
    input: &Path,
    output: &Path,
    target: &str,
    crf: u32,
    audio_kbps: u32,
    duration: Option<f64>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    check_input(input)?;
    let mut args = base_args(input);
    args.push("-map".into());
    args.push("0:v:0".into());
    args.push("-map".into());
    args.push("0:a:0?".into());
    if target == "webm" {
        push_all(
            &mut args,
            &["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", &crf.clamp(0, 63).to_string(), "-deadline", "good", "-cpu-used", "4", "-row-mt", "1"],
        );
    } else {
        push_all(&mut args, &["-c:v", "libx264", "-preset", "medium", "-crf", &crf.clamp(0, 51).to_string(), "-pix_fmt", "yuv420p"]);
    }
    let ac = video_audio_codec(target);
    push_all(&mut args, &["-c:a", ac, "-b:a", &format!("{}k", audio_kbps.clamp(32, 320))]);
    if matches!(target, "mp4" | "mov") {
        push_all(&mut args, &["-movflags", "+faststart"]);
    }
    args.push(output.to_string_lossy().to_string());
    run_ffmpeg(ff, &args, duration, cancel, progress)?;
    verify_output(ff, output, MediaKind::Video)
}

/// Video re-encode with explicit options (optimize and quality enhance).
#[allow(clippy::too_many_arguments)]
pub fn reencode_video(
    ff: &FfmpegTool,
    input: &Path,
    output: &Path,
    target: &str,
    crf: Option<u32>,
    video_kbps: Option<u32>,
    preset: &str,
    max_height: Option<u32>,
    max_fps: Option<u32>,
    audio_kbps: u32,
    duration: Option<f64>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    check_input(input)?;
    let mut args = base_args(input);
    args.push("-map".into());
    args.push("0:v:0".into());
    args.push("-map".into());
    args.push("0:a:0?".into());
    if let Some(h) = max_height.filter(|h| *h >= 144) {
        let filter = format!("scale=-2:'min(ih,{h})':flags=lanczos");
        args.push("-vf".into());
        args.push(filter);
    }
    if let Some(fps) = max_fps.filter(|f| *f >= 1 && *f <= 240) {
        args.push("-r".into());
        args.push(fps.to_string());
    }
    if target == "webm" {
        push_all(&mut args, &["-c:v", "libvpx-vp9", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1"]);
        if let Some(v) = video_kbps {
            args.push("-b:v".into());
            args.push(format!("{v}k"));
        } else {
            args.push("-b:v".into());
            args.push("0".into());
            push_all(&mut args, &["-crf", &crf.unwrap_or(32).clamp(0, 63).to_string()]);
        }
    } else {
        push_all(&mut args, &["-c:v", "libx264", "-preset", preset, "-pix_fmt", "yuv420p"]);
        if let Some(v) = video_kbps {
            push_all(&mut args, &["-b:v", &format!("{v}k"), "-maxrate", &format!("{}k", (v as f64 * 1.5) as u32), "-bufsize", &format!("{}k", v * 2)]);
        } else {
            push_all(&mut args, &["-crf", &crf.unwrap_or(28).clamp(0, 51).to_string()]);
        }
    }
    let ac = video_audio_codec(target);
    push_all(&mut args, &["-c:a", ac, "-b:a", &format!("{}k", audio_kbps.clamp(32, 320))]);
    if matches!(target, "mp4" | "mov") {
        push_all(&mut args, &["-movflags", "+faststart"]);
    }
    args.push(output.to_string_lossy().to_string());
    run_ffmpeg(ff, &args, duration, cancel, progress)?;
    verify_output(ff, output, MediaKind::Video)
}

/// Bitrate (kbps) that makes a file of `duration` seconds close to `target_bytes`.
pub fn bitrate_for_target(target_bytes: u64, duration: f64) -> f64 {
    if duration <= 0.0 {
        return 0.0;
    }
    target_bytes as f64 * 8.0 / duration / 1000.0
}

/// Video size-target: split the total bitrate between video and audio.
pub fn video_size_target_kbps(target_bytes: u64, duration: f64) -> AppResult<(u32, u32)> {
    let total = bitrate_for_target(target_bytes, duration);
    if total < 100.0 {
        return Err(AppError::msg(
            "Target size is too small for the length of this video. Choose a larger target or use an image file.",
        ));
    }
    let audio = (total * 0.15).clamp(48.0, 192.0).round() as u32;
    let video = (total - audio as f64).floor() as u32;
    if video < 64 {
        return Err(AppError::msg(
            "Target size is too small for the length of this video. Choose a larger target.",
        ));
    }
    Ok((video, audio))
}

#[allow(dead_code)]
fn redact_for_logs(msg: &str, password: Option<&str>) -> String {
    redact(msg, password)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_probe_output() {
        let text = "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'a.mp4':\n  Duration: 00:01:02.50, start: 0.000000, bitrate: 500 kb/s\n  Stream #0:0: Video: h264, yuv420p, 1920x1080, 30 fps";
        let p = parse_probe(text);
        assert_eq!(p.duration, Some(62.5));
        assert_eq!(p.width, Some(1920));
        assert_eq!(p.height, Some(1080));
        assert!(p.has_video);
        assert!(!p.has_audio);
    }

    #[test]
    fn bitrate_math() {
        let b = bitrate_for_target(1_000_000, 10.0);
        assert!((b - 800.0).abs() < 0.01);
        let (v, a) = video_size_target_kbps(5_000_000, 60.0).unwrap();
        assert!(v + a <= 700 && v > 500);
    }
}
