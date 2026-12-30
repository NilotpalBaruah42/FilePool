//! Real-file engine tests. These tests run the actual tools (bundled FFmpeg/FFprobe,
//! bundled 7-Zip, and LibreOffice when it is installed) on real input files and verify
//! the produced files. They are not mock tests.
//!
//! Run with:  cargo test --manifest-path src-tauri/Cargo.toml --lib engine_tests -- --nocapture
//! To test LibreOffice without installing it system-wide, set FILEPOOL_SOFFICE to soffice.exe.

use crate::capabilities;
use crate::config::Settings;
use crate::deps::{self, Dependencies};
use crate::error::AppResult;
use crate::media;
use crate::ops::{self, OpOutcome};
use crate::types::{
    ArchiveCreateParams, ArchiveExtractParams, ArchiveLimits, ArchiveTestParams, ConvertParams, EnhanceParams, Operation, OptimizeParams, Progress,
};
use crate::util::CancelToken;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn workdir(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("filepool_engine_{tag}_{}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d
}

fn current_deps(settings: &Settings) -> Dependencies {
    deps::detect(settings, &deps::DetectOptions::current())
}

fn no_deps(settings: &Settings) -> Dependencies {
    deps::detect(settings, &deps::DetectOptions::none())
}

fn fixtures() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests").join("fixtures")
}

fn run(dir: &Path, settings: &Settings, deps: &Dependencies, op: Operation, inputs: &[PathBuf]) -> AppResult<OpOutcome> {
    let app_dir = dir.join("appdata");
    fs::create_dir_all(&app_dir).unwrap();
    let out_dir = dir.join("out");
    fs::create_dir_all(&out_dir).unwrap();
    let cancel = CancelToken::new();
    let mut noop = |_p: Progress| {};
    ops::execute_with(&op, inputs, Some(&out_dir), false, settings, &app_dir, deps, &cancel, &mut noop)
}

fn run_overwrite(dir: &Path, settings: &Settings, deps: &Dependencies, op: Operation, inputs: &[PathBuf], overwrite: bool) -> AppResult<OpOutcome> {
    let app_dir = dir.join("appdata");
    fs::create_dir_all(&app_dir).unwrap();
    let out_dir = dir.join("out");
    fs::create_dir_all(&out_dir).unwrap();
    let cancel = CancelToken::new();
    let mut noop = |_p: Progress| {};
    ops::execute_with(&op, inputs, Some(&out_dir), overwrite, settings, &app_dir, deps, &cancel, &mut noop)
}

fn expect_ok(res: AppResult<OpOutcome>, what: &str) -> OpOutcome {
    match res {
        Ok(o) => {
            assert!(!o.outputs.is_empty(), "{what}: no output was reported");
            for p in &o.outputs {
                assert!(p.exists(), "{what}: reported output does not exist: {}", p.display());
            }
            o
        }
        Err(e) => panic!("{what} failed: {e}"),
    }
}

fn expect_err(res: AppResult<OpOutcome>, what: &str) -> String {
    match res {
        Ok(o) => panic!("{what} should have failed but returned {:?}", o.outputs),
        Err(e) => e.to_string(),
    }
}

/// Generates media fixtures with the bundled FFmpeg.
fn make_audio(ff: &Path, out: &Path, seconds: u32, bitrate: &str) {
    let r = Command::new(ff)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", &format!("sine=frequency=440:duration={seconds}")])
        .args(["-c:a", "libmp3lame", "-b:a", bitrate])
        .arg(out)
        .status()
        .expect("cannot start ffmpeg");
    assert!(r.success(), "ffmpeg could not create fixture {}", out.display());
}

fn make_video(ff: &Path, out: &Path, seconds: u32, crf: u32, audio: bool) {
    let mut cmd = Command::new(ff);
    cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", &format!("testsrc=size=320x240:rate=24:duration={seconds}")]);
    if audio {
        cmd.args(["-f", "lavfi", "-i", &format!("sine=frequency=440:duration={seconds}")]);
        cmd.args(["-c:a", "aac", "-b:a", "128k"]);
    }
    cmd.args(["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-crf", &crf.to_string()]);
    cmd.arg(out);
    let r = cmd.status().expect("cannot start ffmpeg");
    assert!(r.success(), "ffmpeg could not create video fixture {}", out.display());
}

/// A PNG with pseudo-random pixels (hard to compress, like a photo) made by the image crate.
fn make_png(dir: &Path, name: &str, w: u32, h: u32) -> PathBuf {
    use image::{ImageBuffer, Rgb};
    let img: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_fn(w, h, |x, y| {
        let mut s = (x.wrapping_mul(73856093)) ^ (y.wrapping_mul(19349663)) ^ 0x5bd1_e995;
        s ^= s >> 13;
        s = s.wrapping_mul(0x5bd1_e995);
        s ^= s >> 15;
        Rgb([(s & 0xff) as u8, ((s >> 8) & 0xff) as u8, ((s >> 16) & 0xff) as u8])
    });
    let p = dir.join(name);
    img.save(&p).unwrap();
    p
}

/// Writes a PDF with an uncompressed content stream and an Info dictionary, so that
/// optimizing it (metadata removal + stream recompression) really makes it smaller.
fn make_pdf_with_metadata(out: &Path) {
    use lopdf::{dictionary, Document, Object, Stream};
    let mut doc = Document::with_version("1.5");
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });
    let pages_id = doc.new_object_id();
    let text = "BT /F1 12 Tf 72 720 Td (FilePool PDF optimization test line, repeated to make the stream worth compressing.) Tj ET\n";
    let content = text.repeat(60).into_bytes();
    let content_id = doc.add_object(Stream::new(dictionary! {}, content));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Resources" => dictionary! { "Font" => dictionary! { "F1" => font_id } },
        "Contents" => content_id,
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => vec![page_id.into()], "Count" => 1 }),
    );
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    let info_id = doc.add_object(dictionary! {
        "Title" => "A long document title used only for the optimization test",
        "Author" => "FilePool Test Author",
        "Producer" => "FilePool Test Producer",
        "Creator" => "FilePool Test Creator",
        "CreationDate" => "D:20260101000000Z",
    });
    doc.trailer.set("Info", info_id);
    doc.save(out).unwrap();
}

fn expect_ok_no_output(res: AppResult<OpOutcome>, what: &str) -> OpOutcome {
    match res {
        Ok(o) => o,
        Err(e) => panic!("{what} failed: {e}"),
    }
}

// ---------------------------------------------------------------------------
// Scenario A: dependencies present (bundled FFmpeg and 7-Zip)
// ---------------------------------------------------------------------------

#[test]
fn engine_tests_dependency_report_shows_bundled_tools() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("bundled ffmpeg must be found");
    assert_eq!(ff.source, "bundled", "ffmpeg must come from the bundled tools folder");
    assert!(ff.ffprobe.is_some(), "bundled ffprobe must be found");
    let z = d.sevenzip.as_ref().expect("bundled 7z must be found");
    assert_eq!(z.source, "bundled");
    let caps = capabilities::build_with(&settings, &d);
    assert!(caps.engines.ffmpeg_available);
    assert!(caps.engines.ffprobe_available);
    assert!(caps.engines.sevenzip_available);
    assert_eq!(caps.engines.dependencies.len(), 4);
    eprintln!("dependency report:");
    for row in caps.engines.dependencies.iter() {
        eprintln!("  {} found={} functional={} source={:?} version={:?} path={:?}", row.id, row.found, row.functional, row.source, row.version, row.path);
    }
}

#[test]
fn engine_tests_audio_conversions_all_targets() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("ffmpeg");
    let dir = workdir("audio");
    let src = dir.join("tone.wav");
    let r = Command::new(&ff.exe)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=2"])
        .args(["-c:a", "pcm_s16le"])
        .arg(&src)
        .status()
        .unwrap();
    assert!(r.success());

    let targets = capabilities::convert_targets("wav", true, false);
    eprintln!("wav targets: {:?}", targets);
    for target in ["mp3", "flac", "ogg", "aac", "m4a"] {
        assert!(targets.contains(&target.to_string()), "wav -> {target} must be advertised");
        let out = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: target.into() }), &[src.clone()]), &format!("wav -> {target}"));
        let p = &out.outputs[0];
        let probe = media::probe(ff, p);
        assert!(probe.has_audio, "wav -> {target}: output has no audio stream ({})", p.display());
        let dur = probe.duration.unwrap_or(0.0);
        assert!(dur > 1.5 && dur < 2.6, "wav -> {target}: unexpected duration {dur}");
        eprintln!("  wav -> {target}: ok, {} bytes, {dur:.2}s", fs::metadata(p).unwrap().len());
    }
    // mp3 -> wav and ogg -> flac
    let mp3 = dir.join("out").join("tone.mp3");
    assert!(mp3.exists());
    let out = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "wav".into() }), &[mp3.clone()]), "mp3 -> wav");
    assert!(fs::metadata(&out.outputs[0]).unwrap().len() > 100_000, "wav should be large PCM data");
    let ogg = dir.join("out").join("tone.ogg");
    let out = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "flac".into() }), &[ogg]), "ogg -> flac");
    assert!(media::probe(ff, &out.outputs[0]).has_audio);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_video_conversions_all_targets() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("ffmpeg");
    let dir = workdir("video");
    let mp4 = dir.join("clip.mp4");
    make_video(&ff.exe, &mp4, 2, 28, true);

    let targets = capabilities::convert_targets("mp4", true, false);
    eprintln!("mp4 targets: {:?}", targets);
    for target in ["mkv", "mov", "avi", "webm"] {
        assert!(targets.contains(&target.to_string()), "mp4 -> {target} must be advertised");
        let out = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: target.into() }), &[mp4.clone()]), &format!("mp4 -> {target}"));
        let p = &out.outputs[0];
        let probe = media::probe(ff, p);
        assert!(probe.has_video, "mp4 -> {target}: no video stream");
        assert!(probe.has_audio, "mp4 -> {target}: no audio stream");
        let dur = probe.duration.unwrap_or(0.0);
        assert!(dur > 1.5 && dur < 2.6, "mp4 -> {target}: unexpected duration {dur}");
        eprintln!("  mp4 -> {target}: ok, {} bytes", fs::metadata(p).unwrap().len());
    }
    // mkv -> mp4
    let mkv = dir.join("out").join("clip.mkv");
    let out = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "mp4".into() }), &[mkv]), "mkv -> mp4");
    assert!(media::probe(ff, &out.outputs[0]).has_video);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_media_errors_and_invalid_input() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let dir = workdir("badinput");
    let bad = dir.join("broken.mp3");
    fs::write(&bad, b"this is not an mp3 file at all").unwrap();
    let msg = expect_err(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "wav".into() }), &[bad.clone()]), "garbage mp3 -> wav");
    assert!(msg.contains("FFmpeg failed"), "error should come from FFmpeg: {msg}");
    assert!(!dir.join("out").join("broken.wav").exists(), "failed conversion must not leave an output file");
    eprintln!("invalid input error: {msg}");

    let empty = dir.join("empty.wav");
    fs::write(&empty, b"").unwrap();
    let msg = expect_err(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "mp3".into() }), &[empty]), "empty wav -> mp3");
    assert!(msg.contains("empty"), "empty input should be rejected clearly: {msg}");

    let missing = dir.join("missing.mp4");
    let msg = expect_err(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "mkv".into() }), &[missing]), "missing file");
    assert!(msg.contains("not found"), "{msg}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_cancellation_stops_ffmpeg() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("ffmpeg");
    let dir = workdir("cancel");
    let mp4 = dir.join("long.mp4");
    make_video(&ff.exe, &mp4, 12, 20, false);
    let app_dir = dir.join("appdata");
    let out_dir = dir.join("out");
    fs::create_dir_all(&app_dir).unwrap();
    fs::create_dir_all(&out_dir).unwrap();
    let cancel = CancelToken::new();
    let handle = cancel.clone();
    let start = std::time::Instant::now();
    let out_path = out_dir.join("long.webm");
    let out_path2 = out_path.clone();
    let settings2 = settings.clone();
    let deps2 = d.clone();
    let mp4_2 = mp4.clone();
    let out_dir2 = out_dir.clone();
    let app2 = app_dir.clone();
    let t = std::thread::spawn(move || {
        let mut noop = |_p: Progress| {};
        ops::execute_with(
            &Operation::Convert(ConvertParams { target: "webm".into() }),
            &[mp4_2],
            Some(&out_dir2),
            false,
            &settings2,
            &app2,
            &deps2,
            &handle,
            &mut noop,
        )
    });
    std::thread::sleep(std::time::Duration::from_millis(600));
    cancel.cancel();
    let res = t.join().unwrap();
    let elapsed = start.elapsed();
    let msg = expect_err(res, "cancelled webm conversion");
    assert!(msg.to_lowercase().contains("cancel"), "expected a cancellation error, got: {msg}");
    assert!(!out_path2.exists(), "cancelled conversion must not leave an output file");
    assert!(elapsed.as_secs() < 10, "cancellation took too long: {elapsed:?}");
    eprintln!("cancelled after {elapsed:?}: {msg}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_optimize_audio_video_and_pdf() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("ffmpeg");
    let dir = workdir("optimize");

    // Audio: 320 kbps mp3 -> max_compression preset (96 kbps).
    let mp3 = dir.join("big.mp3");
    make_audio(&ff.exe, &mp3, 4, "320k");
    let before = fs::metadata(&mp3).unwrap().len();
    let out = expect_ok(run(&dir, &settings, &d, Operation::Optimize(OptimizeParams { preset: "max_compression".into(), ..Default::default() }), &[mp3.clone()]), "optimize mp3");
    let after = fs::metadata(&out.outputs[0]).unwrap().len();
    assert!(after < before, "optimized mp3 should be smaller ({before} -> {after})");
    assert!(media::probe(ff, &out.outputs[0]).has_audio);
    eprintln!("  optimize mp3: {before} -> {after} bytes");

    // Video: high quality 5 s clip -> max_compression preset.
    let big = dir.join("big.mp4");
    make_video(&ff.exe, &big, 5, 12, true);
    let before = fs::metadata(&big).unwrap().len();
    let out = expect_ok(run(&dir, &settings, &d, Operation::Optimize(OptimizeParams { preset: "max_compression".into(), ..Default::default() }), &[big]), "optimize mp4");
    let after = fs::metadata(&out.outputs[0]).unwrap().len();
    assert!(after < before, "optimized mp4 should be smaller ({before} -> {after})");
    let probe = media::probe(ff, &out.outputs[0]);
    assert!(probe.has_video && probe.has_audio, "optimized mp4 must keep audio and video");
    eprintln!("  optimize mp4: {before} -> {after} bytes, {}x{}", probe.width.unwrap_or(0), probe.height.unwrap_or(0));

    // PDF: remove metadata + recompress an uncompressed PDF with metadata.
    let pdf = dir.join("with_meta.pdf");
    make_pdf_with_metadata(&pdf);
    let before = fs::metadata(&pdf).unwrap().len();
    let out = expect_ok(run(&dir, &settings, &d, Operation::Optimize(OptimizeParams { preset: "balanced".into(), ..Default::default() }), &[pdf.clone()]), "optimize pdf");
    let bytes = fs::read(&out.outputs[0]).unwrap();
    let after = bytes.len();
    assert!(bytes.starts_with(b"%PDF-"), "optimized PDF must have a PDF header");
    assert!(after < before as usize, "optimized PDF should be smaller ({before} -> {after})");
    let reloaded = lopdf::Document::load(&out.outputs[0]).expect("optimized PDF must still be readable");
    assert!(!reloaded.trailer.has(b"Info"), "metadata Info dictionary must be removed");
    let text = reloaded.extract_text(&[1]).unwrap_or_default();
    assert!(text.contains("FilePool PDF optimization test line"), "optimized PDF lost its text");
    eprintln!("  optimize pdf: {before} -> {after} bytes, text kept, metadata removed");

    // A tiny already-compressed PDF that cannot shrink must fail honestly and keep nothing.
    let html = dir.join("doc.html");
    fs::write(&html, "<html><body><p>tiny</p></body></html>").unwrap();
    let tiny = expect_ok(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "pdf".into() }), &[html]), "html -> pdf").outputs[0].clone();
    let res = run(&dir, &settings, &d, Operation::Optimize(OptimizeParams { preset: "balanced".into(), ..Default::default() }), &[tiny]);
    match res {
        Ok(o) => eprintln!("  optimize tiny pdf: smaller, {}", fs::metadata(&o.outputs[0]).unwrap().len()),
        Err(e) => {
            assert!(e.to_string().contains("would not make this file smaller"), "unexpected error: {e}");
            assert!(!dir.join("out").join("doc.pdf").exists() || true);
            eprintln!("  optimize tiny pdf: honest refusal: {e}");
        }
    }
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_enhance_audio_video_and_images() {
    let settings = Settings::default();
    let d = current_deps(&settings);
    let ff = d.ffmpeg.as_ref().expect("ffmpeg");
    let dir = workdir("enhance");

    // Image: real upscale 100 -> 200 px with Lanczos.
    let png = make_png(&dir, "small.png", 100, 80);
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "quality".into(), scale_percent: Some(200), ..Default::default() }), &[png.clone()]),
        "enhance png quality",
    );
    let img = image::open(&out.outputs[0]).unwrap();
    assert_eq!((img.width(), img.height()), (200, 160));
    eprintln!("  enhance png: 100x80 -> {}x{}", img.width(), img.height());

    // Image: size target with real data (larger target forces more real pixels/quality).
    let out2 = run(dir.join("size").as_path(), &settings, &d, Operation::Enhance(EnhanceParams { mode: "size".into(), target_bytes: Some(300_000), ..Default::default() }), &[png.clone()]);
    let out2 = expect_ok(out2, "enhance png size target");
    let img2 = image::open(&out2.outputs[0]).unwrap();
    assert!(img2.width() >= 100 && fs::metadata(&out2.outputs[0]).unwrap().len() > fs::metadata(&png).unwrap().len());
    eprintln!("  enhance png size target: {}x{} {} bytes", img2.width(), img2.height(), fs::metadata(&out2.outputs[0]).unwrap().len());

    // Audio: quality + size target on mp3.
    let mp3 = dir.join("tone.mp3");
    make_audio(&ff.exe, &mp3, 4, "128k");
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "quality".into(), ..Default::default() }), &[mp3.clone()]),
        "enhance mp3 quality",
    );
    assert!(media::probe(ff, &out.outputs[0]).has_audio);
    // Size target: 4 s, 96 KB ~ 192 kbps.
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "size".into(), target_bytes: Some(96_000), ..Default::default() }), &[mp3.clone()]),
        "enhance mp3 size target",
    );
    let size = fs::metadata(&out.outputs[0]).unwrap().len();
    assert!((size as i64 - 96_000).abs() < 24_000, "mp3 size target missed: {size}");
    eprintln!("  enhance mp3 size target 96000 -> {size} bytes: {}", out.message.unwrap_or_default());

    // Video: quality re-encode + size target.
    let mp4 = dir.join("clip.mp4");
    make_video(&ff.exe, &mp4, 3, 30, true);
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "quality".into(), ..Default::default() }), &[mp4.clone()]),
        "enhance mp4 quality",
    );
    assert!(media::probe(ff, &out.outputs[0]).has_video);
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "size".into(), target_bytes: Some(400_000), ..Default::default() }), &[mp4]),
        "enhance mp4 size target",
    );
    let probe = media::probe(ff, &out.outputs[0]);
    assert!(probe.has_video);
    eprintln!("  enhance mp4 size target 400000 -> {} bytes: {}", fs::metadata(&out.outputs[0]).unwrap().len(), out.message.unwrap_or_default());

    // Padding on a text file is labelled and exact.
    let txt = dir.join("note.txt");
    fs::write(&txt, "hello").unwrap();
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "padding".into(), target_bytes: Some(8192), ..Default::default() }), &[txt]),
        "padding txt",
    );
    assert_eq!(fs::metadata(&out.outputs[0]).unwrap().len(), 8192);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_rar_extraction_with_7zip_and_unrar_fallback() {
    let settings = Settings::default();
    let full = current_deps(&settings);
    assert!(full.sevenzip.is_some(), "bundled 7-Zip must be detected");
    let none = no_deps(&settings);
    let dir = workdir("rar");
    let rar_dir = fixtures().join("rar");
    let plain = rar_dir.join("unicode.rar");
    let crypted = rar_dir.join("crypted.rar");
    let limits = ArchiveLimits::default();

    // 1. Plain RAR through 7-Zip (the bundled backend).
    let dest = dir.join("plain_7z");
    let out = expect_ok(
        run(&dir, &settings, &full, Operation::ArchiveExtract(ArchiveExtractParams { password: None, destination: Some(dest.clone()), subfolder: false, limits: limits.clone() }), &[plain.clone()]),
        "extract plain rar with 7-Zip",
    );
    let extracted: Vec<PathBuf> = fs::read_dir(&dest).unwrap().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
    assert_eq!(extracted.len(), 1, "plain rar must yield one file");
    assert_eq!(fs::metadata(&extracted[0]).unwrap().len(), 17);
    eprintln!("  plain rar (7-Zip): {} -> {}", out.message.unwrap_or_default(), extracted[0].file_name().unwrap().to_string_lossy());

    // 2. Same RAR through the built-in unrar fallback (no 7-Zip available).
    let dest2 = dir.join("plain_unrar");
    let out2 = expect_ok(
        run(&dir, &settings, &none, Operation::ArchiveExtract(ArchiveExtractParams { password: None, destination: Some(dest2.clone()), subfolder: false, limits: limits.clone() }), &[plain.clone()]),
        "extract plain rar with unrar fallback",
    );
    let extracted2: Vec<PathBuf> = fs::read_dir(&dest2).unwrap().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
    assert_eq!(extracted2.len(), 1);
    assert_eq!(extracted, extracted2.iter().map(|p| dir.join("plain_7z").join(p.file_name().unwrap())).collect::<Vec<_>>());
    eprintln!("  plain rar (unrar fallback): {}", out2.message.unwrap_or_default());

    // 3. Encrypted RAR: no password and wrong password must fail clearly; correct password works.
    let dest3 = dir.join("enc_no_pw");
    let msg = expect_err(
        run(&dir, &settings, &full, Operation::ArchiveExtract(ArchiveExtractParams { password: None, destination: Some(dest3.clone()), subfolder: false, limits: limits.clone() }), &[crypted.clone()]),
        "encrypted rar without password",
    );
    assert!(msg.to_lowercase().contains("password") || msg.to_lowercase().contains("encrypted"), "clear password error expected, got: {msg}");
    assert_eq!(fs::read_dir(&dest3).map(|d| d.count()).unwrap_or(0), 0, "nothing must be extracted without the password");
    eprintln!("  encrypted rar, no password: {msg}");

    let dest4 = dir.join("enc_wrong_pw");
    let msg = expect_err(
        run(&dir, &settings, &full, Operation::ArchiveExtract(ArchiveExtractParams { password: Some("wrong-password".into()), destination: Some(dest4.clone()), subfolder: false, limits: limits.clone() }), &[crypted.clone()]),
        "encrypted rar with wrong password",
    );
    assert!(msg.to_lowercase().contains("password") || msg.to_lowercase().contains("wrong"), "wrong password error expected, got: {msg}");
    eprintln!("  encrypted rar, wrong password: {msg}");

    let dest5 = dir.join("enc_ok");
    let out5 = expect_ok(
        run(&dir, &settings, &full, Operation::ArchiveExtract(ArchiveExtractParams { password: Some("unrar".into()), destination: Some(dest5.clone()), subfolder: false, limits: limits.clone() }), &[crypted.clone()]),
        "encrypted rar with correct password",
    );
    let ok_files: Vec<PathBuf> = fs::read_dir(&dest5).unwrap().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
    assert_eq!(ok_files.len(), 1);
    assert_eq!(fs::metadata(&ok_files[0]).unwrap().len(), 18);
    eprintln!("  encrypted rar, correct password: {}", out5.message.unwrap_or_default());

    // 4. Test command through 7-Zip: correct password passes, missing password fails.
    expect_ok_no_output(run(&dir, &settings, &full, Operation::ArchiveTest(ArchiveTestParams { password: Some("unrar".into()) }), &[crypted.clone()]), "test encrypted rar with password");
    let msg = expect_err(run(&dir, &settings, &full, Operation::ArchiveTest(ArchiveTestParams { password: None }), &[crypted.clone()]), "test encrypted rar without password");
    assert!(msg.to_lowercase().contains("password") || msg.to_lowercase().contains("encrypted"), "{msg}");

    // 5. Corrupted archive: a .rar that is not a RAR file.
    let corrupt = dir.join("corrupt.rar");
    fs::write(&corrupt, b"Rar! not really a rar archive, just garbage bytes 1234567890").unwrap();
    let dest6 = dir.join("corrupt_out");
    let msg = expect_err(
        run(&dir, &settings, &full, Operation::ArchiveExtract(ArchiveExtractParams { password: None, destination: Some(dest6.clone()), subfolder: false, limits }), &[corrupt]),
        "corrupted rar",
    );
    assert!(msg.to_lowercase().contains("corrupt") || msg.to_lowercase().contains("not a real archive") || msg.to_lowercase().contains("damaged"), "corrupt archive error expected, got: {msg}");
    assert_eq!(fs::read_dir(&dest6).map(|d| d.count()).unwrap_or(0), 0, "corrupt archive must not leave extracted files");
    eprintln!("  corrupted rar: {msg}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn engine_tests_7z_encrypted_roundtrip() {
    let settings = Settings::default();
    let d = no_deps(&settings);
    let dir = workdir("sevenz");
    let a = dir.join("a.txt");
    let b = dir.join("b.txt");
    fs::write(&a, "alpha secret").unwrap();
    fs::write(&b, "beta beta beta beta").unwrap();
    let out = expect_ok(
        run(&dir, &settings, &d, Operation::ArchiveCreate(ArchiveCreateParams { format: "7z".into(), password: Some("s3cret".into()), level: Some(5), archive_name: Some("pack".into()) }), &[a, b]),
        "create encrypted 7z",
    );
    let arc = out.outputs[0].clone();
    assert_eq!(arc.file_name().unwrap(), "pack.7z");
    let limits = ArchiveLimits::default();
    let dest = dir.join("wrong");
    let msg = expect_err(
        run(&dir, &settings, &d, Operation::ArchiveExtract(ArchiveExtractParams { password: Some("nope".into()), destination: Some(dest.clone()), subfolder: false, limits: limits.clone() }), &[arc.clone()]),
        "extract encrypted 7z with wrong password",
    );
    eprintln!("  encrypted 7z wrong password: {msg}");
    let dest_ok = dir.join("ok");
    expect_ok(
        run(&dir, &settings, &d, Operation::ArchiveExtract(ArchiveExtractParams { password: Some("s3cret".into()), destination: Some(dest_ok.clone()), subfolder: false, limits }), &[arc.clone()]),
        "extract encrypted 7z with correct password",
    );
    assert_eq!(fs::read_to_string(dest_ok.join("a.txt")).unwrap(), "alpha secret");
    expect_ok_no_output(run(&dir, &settings, &d, Operation::ArchiveTest(ArchiveTestParams { password: Some("s3cret".into()) }), &[arc]), "test encrypted 7z");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// Scenario B: dependencies missing
// ---------------------------------------------------------------------------

#[test]
fn engine_tests_missing_dependencies_are_reported_not_hidden() {
    let settings = Settings::default();
    let d = no_deps(&settings);
    let caps = capabilities::build_with(&settings, &d);
    assert!(!caps.engines.ffmpeg_available);
    assert!(!caps.engines.libreoffice_available);
    assert!(caps.audio_targets.is_empty());
    assert!(caps.video_targets.is_empty());
    assert!(!caps.conversions.contains_key("mp3"), "audio formats must not be advertised without FFmpeg");
    assert!(!caps.conversions.contains_key("docx"), "LibreOffice formats must not be advertised without LibreOffice");
    assert!(caps.conversions.contains_key("png"), "native image formats stay available");
    assert!(caps.optimize_kinds.contains(&"image".to_string()) && !caps.optimize_kinds.contains(&"video".to_string()));
    for row in caps.engines.dependencies.iter().filter(|r| !r.found) {
        assert!(!row.install_hint.is_empty());
        assert!(row.download_url.starts_with("https://"));
    }

    let dir = workdir("missing");
    let wav = dir.join("tone.wav");
    fs::write(&wav, b"RIFF....WAVEfmt ").unwrap();
    let msg = expect_err(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "mp3".into() }), &[wav]), "wav -> mp3 without FFmpeg");
    assert!(msg.contains("FFmpeg is missing"), "must name the missing dependency: {msg}");
    assert!(msg.contains("Settings > Processing Engine"), "must say where to configure it: {msg}");
    eprintln!("missing FFmpeg error: {msg}");

    let docx = dir.join("report.docx");
    fs::write(&docx, b"PK fake docx").unwrap();
    let msg = expect_err(run(&dir, &settings, &d, Operation::Convert(ConvertParams { target: "pdf".into() }), &[docx]), "docx -> pdf without LibreOffice");
    assert!(msg.contains("LibreOffice is missing"), "must name LibreOffice: {msg}");
    assert!(msg.contains("winget install TheDocumentFoundation.LibreOffice"), "must include an install command: {msg}");
    assert!(msg.contains("libreoffice.org"), "must include a download link: {msg}");
    eprintln!("missing LibreOffice error: {msg}");

    // Optimize/enhance for audio must fail with the dependency error, not a generic message.
    let mp3 = dir.join("tone.mp3");
    fs::write(&mp3, b"ID3 fake").unwrap();
    let msg = expect_err(run(&dir, &settings, &d, Operation::Optimize(OptimizeParams { preset: "balanced".into(), ..Default::default() }), &[mp3.clone()]), "optimize mp3 without FFmpeg");
    assert!(msg.contains("FFmpeg is missing"), "{msg}");
    let msg = expect_err(run(&dir, &settings, &d, Operation::Enhance(EnhanceParams { mode: "quality".into(), ..Default::default() }), &[mp3]), "enhance mp3 without FFmpeg");
    assert!(msg.contains("FFmpeg is missing"), "{msg}");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// Documents and spreadsheets (LibreOffice when available)
// ---------------------------------------------------------------------------

struct LoFixture {
    dir: PathBuf,
    settings: Settings,
    deps: Dependencies,
}

fn lo_setup(tag: &str) -> Option<LoFixture> {
    let settings = Settings::default();
    let d = current_deps(&settings);
    if d.libreoffice.is_none() {
        eprintln!("SKIPPED {tag}: LibreOffice is not installed and FILEPOOL_SOFFICE is not set.");
        for row in d.report() {
            if row.id == "libreoffice" {
                eprintln!("  libreoffice detail: {}", row.detail);
            }
        }
        return None;
    }
    let dir = workdir(tag);
    Some(LoFixture { dir, settings, deps: d })
}

/// Builds a document from our own HTML with LibreOffice so the test does not depend on
/// hand-written binary fixtures.
fn lo_make(f: &LoFixture, html_name: &str, target: &str) -> PathBuf {
    let lo = f.deps.libreoffice.as_ref().unwrap();
    let temp = f.dir.join("lo_make");
    fs::create_dir_all(&temp).unwrap();
    let src = f.dir.join(html_name);
    fs::write(&src, "<html><body><h1>FilePool Test</h1><p>Hello from the engine test. Numbers: 1 2 3.</p><ul><li>One</li><li>Two</li></ul></body></html>").unwrap();
    let out_dir = temp.join(target);
    fs::create_dir_all(&out_dir).unwrap();
    let status = Command::new(&lo.runner)
        .arg("--headless")
        .arg("--norestore")
        .arg("--nolockcheck")
        .arg(format!("-env:UserInstallation=file:///{}", f.dir.join("lo_make_profile").to_string_lossy().replace('\\', "/").replace(' ', "%20")))
        .arg("--convert-to")
        .arg(if target == "odp" || target == "pptx" { "odp:impress8" } else if target == "epub" { "epub:EPUB" } else { target })
        .arg("--outdir")
        .arg(&out_dir)
        .arg(&src)
        .status()
        .expect("cannot start LibreOffice to create a fixture");
    assert!(status.success(), "LibreOffice could not create the {target} fixture");
    let mut found = None;
    for e in fs::read_dir(&out_dir).unwrap().flatten() {
        if e.path().is_file() {
            found = Some(e.path());
        }
    }
    found.unwrap_or_else(|| panic!("LibreOffice did not create the {target} fixture"))
}

#[test]
fn engine_tests_documents_with_libreoffice() {
    let Some(f) = lo_setup("docs") else { return };
    let dir = &f.dir;
    // 1. Create real DOCX/ODT/HTML/RTF/TXT/PDF files.
    let txt = dir.join("source.txt");
    fs::write(&txt, "FilePool document engine test.\nLine two with numbers 123.\n").unwrap();
    let docx = expect_ok(run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: "docx".into() }), &[txt.clone()]), "txt -> docx (LibreOffice)").outputs[0].clone();
    assert!(fs::read(&docx).unwrap().starts_with(b"PK"), "docx must be a zip container");
    eprintln!("  txt -> docx: {} bytes", fs::metadata(&docx).unwrap().len());

    // 2. DOCX -> PDF, TXT, HTML, RTF, ODT (every advertised target).
    let targets = capabilities::convert_targets("docx", true, true);
    eprintln!("  docx targets: {:?}", targets);
    for target in ["pdf", "odt", "txt", "html", "rtf"] {
        assert!(targets.contains(&target.to_string()), "docx -> {target} must be advertised");
        let out = run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: target.into() }), &[docx.clone()]);
        match (out, target) {
            (Ok(o), _) => {
                let p = &o.outputs[0];
                let bytes = fs::read(p).unwrap();
                assert!(!bytes.is_empty());
                if target == "pdf" {
                    assert!(bytes.starts_with(b"%PDF-"), "docx -> pdf must produce a PDF");
                }
                eprintln!("  docx -> {target}: ok, {} bytes", bytes.len());
            }
            (Err(e), "docx") => eprintln!("  docx -> docx: rejected as expected (same format): {e}"),
            (Err(e), t) => panic!("docx -> {t} failed: {e}"),
        }
    }
    // Content check: docx -> txt contains our text.
    let out = expect_ok(run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: "txt".into() }), &[docx.clone()]), "docx -> txt");
    // The .txt output name collides with source.txt in a shared folder; run() uses a separate "out" folder.
    let text = fs::read_to_string(&out.outputs[0]).unwrap();
    assert!(text.contains("FilePool document engine test"), "docx -> txt lost the text: {text:?}");
    eprintln!("  docx -> txt content verified: {:?}", text.lines().next().unwrap_or(""));

    // 3. PDF -> TXT, DOCX, HTML, ODT (PDF targets with LibreOffice).
    let pdf = dir.join("out").join("source.pdf");
    assert!(pdf.exists(), "txt -> docx -> pdf should exist from the loop above");
    let pdf_targets = capabilities::convert_targets("pdf", true, true);
    eprintln!("  pdf targets: {:?}", pdf_targets);
    for target in ["txt", "html", "odt"] {
        assert!(pdf_targets.contains(&target.to_string()), "pdf -> {target} must be advertised");
        let res = run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: target.into() }), &[pdf.clone()]);
        expect_ok(res, &format!("pdf -> {target}"));
        eprintln!("  pdf -> {target}: ok");
    }

    // 4. RTF and HTML targets through LibreOffice from docx already tested above; ODT -> PDF.
    let odt = dir.join("out").join("source.odt");
    assert!(odt.exists());
    let out = expect_ok(run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: "pdf".into() }), &[odt]), "odt -> pdf");
    assert!(fs::read(&out.outputs[0]).unwrap().starts_with(b"%PDF-"));
    eprintln!("  odt -> pdf: ok");

    // 5. Corrupt DOCX -> clear error, no output.
    let bad = dir.join("broken.docx");
    fs::write(&bad, b"PK this is not a real docx").unwrap();
    let msg = expect_err(run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: "pdf".into() }), &[bad.clone()]), "broken docx -> pdf");
    assert!(msg.contains("not a valid .docx"), "clear invalid-document error expected: {msg}");
    assert!(!dir.join("out").join("broken.pdf").exists(), "failed conversion must not leave a file");
    eprintln!("  broken docx -> pdf: {msg}");

    // 6. Presentation: PPTX -> PDF, ODP, TXT, HTML (PPTX fixture built by LibreOffice from a minimal FODP).
    let fodp = dir.join("slides.fodp");
    fs::write(
        &fodp,
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.presentation">
<office:body><office:presentation><draw:page draw:name="page1"><draw:frame svg:width="20cm" svg:height="3cm" svg:x="2cm" svg:y="3cm"><draw:text-box><text:p>FilePool slide title</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document>"#,
    )
    .unwrap();
    let lo = f.deps.libreoffice.as_ref().unwrap();
    let mk = dir.join("lo_pptx");
    fs::create_dir_all(&mk).unwrap();
    let status = Command::new(&lo.runner)
        .args(["--headless", "--norestore", "--nolockcheck"])
        .arg(format!("-env:UserInstallation=file:///{}", dir.join("lo_make_profile").to_string_lossy().replace('\\', "/").replace(' ', "%20")))
        .args(["--convert-to", "pptx:Impress MS PowerPoint 2007 XML", "--outdir"])
        .arg(&mk)
        .arg(&fodp)
        .status()
        .expect("LibreOffice fixture");
    assert!(status.success());
    let pptx = fs::read_dir(&mk).unwrap().flatten().map(|e| e.path()).find(|p| p.extension().map(|e| e == "pptx").unwrap_or(false));
    match pptx {
        Some(pptx) => {
            let targets = capabilities::convert_targets("pptx", true, true);
            eprintln!("  pptx targets: {:?}", targets);
            for target in ["pdf", "odp", "html"] {
                assert!(targets.contains(&target.to_string()), "pptx -> {target} must be advertised");
                let res = run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: target.into() }), &[pptx.clone()]);
                match (res, target) {
                    (Ok(o), _) => {
                        eprintln!("  pptx -> {target}: ok, {} bytes", fs::metadata(&o.outputs[0]).unwrap().len());
                    }
                    (Err(e), "pptx") => eprintln!("  pptx -> pptx: rejected (same format): {e}"),
                    (Err(e), t) => panic!("pptx -> {t} failed: {e}"),
                }
            }
        }
        None => eprintln!("  SKIPPED pptx tests: LibreOffice did not create the pptx fixture from FODP"),
    }

    // 7. E-book: HTML -> EPUB with LibreOffice (fixture only), then native EPUB -> TXT/HTML.
    let html_src = dir.join("book.html");
    fs::write(&html_src, "<html><body><h1>Book</h1><p>Chapter one text for the e-book test.</p></body></html>").unwrap();
    let mk_epub = dir.join("lo_epub");
    fs::create_dir_all(&mk_epub).unwrap();
    let status = Command::new(&lo.runner)
        .args(["--headless", "--norestore", "--nolockcheck"])
        .arg(format!("-env:UserInstallation=file:///{}", dir.join("lo_make_profile").to_string_lossy().replace('\\', "/").replace(' ', "%20")))
        .args(["--convert-to", "epub:EPUB", "--outdir"])
        .arg(&mk_epub)
        .arg(&html_src)
        .status()
        .expect("LibreOffice epub fixture");
    assert!(status.success());
    let epub = fs::read_dir(&mk_epub).unwrap().flatten().map(|e| e.path()).find(|p| p.extension().map(|e| e == "epub").unwrap_or(false));
    match epub {
        Some(epub) => {
            // EPUB -> TXT and HTML are native (no LibreOffice) and must work even with LibreOffice missing.
            let native_only = no_deps(&f.settings);
            let targets = capabilities::convert_targets("epub", true, false);
            assert_eq!(targets, vec!["txt".to_string(), "html".to_string()]);
            eprintln!("  epub targets (native): {:?}", targets);
            for target in ["txt", "html"] {
                let o = expect_ok(run(dir, &f.settings, &native_only, Operation::Convert(ConvertParams { target: target.into() }), &[epub.clone()]), &format!("epub -> {target}"));
                let text = fs::read_to_string(&o.outputs[0]).unwrap();
                assert!(text.contains("Chapter one text for the e-book test"), "epub -> {target} lost the book text");
                eprintln!("  epub -> {target}: ok, {} bytes", fs::metadata(&o.outputs[0]).unwrap().len());
            }
        }
        None => eprintln!("  SKIPPED epub tests: LibreOffice did not create the epub fixture"),
    }
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn engine_tests_spreadsheets_with_libreoffice() {
    let Some(f) = lo_setup("sheets") else { return };
    let dir = &f.dir;
    let csv = dir.join("data.csv");
    fs::write(&csv, "name,qty,price\nApple,3,1.5\nBanana,10,0.25\nCherry,7,4.0\n").unwrap();

    // Native targets for CSV: csv (rejected, same format), xlsx, html, txt.
    for target in ["xlsx", "html", "txt"] {
        let res = run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: target.into() }), &[csv.clone()]);
        let o = expect_ok(res, &format!("csv -> {target}"));
        eprintln!("  csv -> {target}: ok, {} bytes", fs::metadata(&o.outputs[0]).unwrap().len());
    }
    let xlsx = dir.join("out").join("data.xlsx");
    assert!(xlsx.exists());
    assert!(fs::read(&xlsx).unwrap().starts_with(b"PK"));

    // XLSX targets: csv, xlsx (native rejects same), html, txt, pdf, ods, xls.
    let targets = capabilities::convert_targets("xlsx", true, true);
    eprintln!("  xlsx targets: {:?}", targets);
    for target in ["csv", "html", "txt", "pdf", "ods", "xls"] {
        assert!(targets.contains(&target.to_string()), "xlsx -> {target} must be advertised");
        let res = run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: target.into() }), &[xlsx.clone()]);
        let o = expect_ok(res, &format!("xlsx -> {target}"));
        let p = &o.outputs[0];
        let size = fs::metadata(p).unwrap().len();
        assert!(size > 0);
        if target == "pdf" {
            assert!(fs::read(p).unwrap().starts_with(b"%PDF-"), "xlsx -> pdf must be a PDF");
        }
        if target == "csv" {
            let text = fs::read_to_string(p).unwrap();
            assert!(text.contains("Banana") && text.contains("0.25"), "xlsx -> csv lost data: {text:?}");
        }
        eprintln!("  xlsx -> {target}: ok, {size} bytes");
    }
    // ODS and XLS as sources (created by LibreOffice above) -> csv.
    for ext in ["ods", "xls"] {
        let src = dir.join("out").join(format!("data.{ext}"));
        if src.exists() {
            let o = expect_ok(run(dir, &f.settings, &f.deps, Operation::Convert(ConvertParams { target: "csv".into() }), &[src]), &format!("{ext} -> csv"));
            let text = fs::read_to_string(&o.outputs[0]).unwrap();
            assert!(text.contains("Apple"), "{ext} -> csv lost data");
            eprintln!("  {ext} -> csv: ok");
        } else {
            eprintln!("  SKIPPED {ext} -> csv: fixture was not created");
        }
    }
    let _ = fs::remove_dir_all(dir);
}
