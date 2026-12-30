//! Image engine: convert, optimize, enhance (quality / size target / labelled padding).

use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::{ensure_parent, pad_file, CancelToken};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilter, PngEncoder};
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, ImageReader};
use std::fs;
use std::io::Cursor;
use std::path::Path;

pub const DECODE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "ico"];
/// Formats this engine can write. WebP reading works, WebP writing is not supported.
pub const ENCODE_EXTS: &[&str] = &["png", "jpg", "jpeg", "bmp", "gif", "tif", "tiff", "ico"];

fn image_format(ext: &str) -> Option<ImageFormat> {
    match ext.to_lowercase().as_str() {
        "png" => Some(ImageFormat::Png),
        "jpg" | "jpeg" => Some(ImageFormat::Jpeg),
        "bmp" => Some(ImageFormat::Bmp),
        "gif" => Some(ImageFormat::Gif),
        "tif" | "tiff" => Some(ImageFormat::Tiff),
        "ico" => Some(ImageFormat::Ico),
        _ => None,
    }
}

pub fn load(input: &Path) -> AppResult<DynamicImage> {
    let reader = ImageReader::open(input)
        .map_err(|e| AppError::msg(format!("Cannot open image {}: {e}", input.display())))?
        .with_guessed_format()
        .map_err(|e| AppError::msg(format!("Cannot read image format: {e}")))?;
    reader
        .decode()
        .map_err(|e| AppError::msg(format!("Cannot decode image {}: {e}", input.display())))
}

fn encode_to_memory(img: &DynamicImage, ext: &str, quality: u8) -> AppResult<Vec<u8>> {
    let ext = ext.to_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => {
            let rgb = img.to_rgb8();
            let mut out = Vec::new();
            let mut enc = JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
            enc.encode_image(&rgb)
                .map_err(|e| AppError::msg(format!("Cannot encode JPEG: {e}")))?;
            Ok(out)
        }
        "png" => {
            let mut out = Vec::new();
            let enc = PngEncoder::new_with_quality(&mut out, CompressionType::Best, PngFilter::Adaptive);
            img.write_with_encoder(enc)
                .map_err(|e| AppError::msg(format!("Cannot encode PNG: {e}")))?;
            Ok(out)
        }
        "bmp" | "gif" | "tif" | "tiff" | "ico" => {
            if ext == "ico" && (img.width() > 256 || img.height() > 256) {
                return Err(AppError::msg("ICO images can be at most 256 x 256 pixels. Choose PNG or another target."));
            }
            let fmt = image_format(&ext).ok_or_else(|| AppError::msg(format!("Unsupported image target: {ext}")))?;
            let mut cursor = Cursor::new(Vec::new());
            img.write_to(&mut cursor, fmt)
                .map_err(|e| AppError::msg(format!("Cannot encode {ext}: {e}")))?;
            Ok(cursor.into_inner())
        }
        _ => Err(AppError::msg(format!("Writing {ext} images is not supported."))),
    }
}

fn filter_of(name: Option<&str>) -> FilterType {
    match name.unwrap_or("lanczos") {
        "nearest" => FilterType::Nearest,
        "bilinear" => FilterType::Triangle,
        "bicubic" => FilterType::CatmullRom,
        _ => FilterType::Lanczos3,
    }
}

fn scaled(img: &DynamicImage, percent: u32, filter: FilterType) -> DynamicImage {
    let percent = percent.clamp(10, 800);
    if percent == 100 {
        return img.clone();
    }
    let nw = ((img.width() as f64 * percent as f64 / 100.0).round() as u32).clamp(1, 12000);
    let nh = ((img.height() as f64 * percent as f64 / 100.0).round() as u32).clamp(1, 12000);
    if nw == img.width() && nh == img.height() {
        return img.clone();
    }
    DynamicImage::ImageRgba8(image::imageops::resize(img, nw, nh, filter))
}

/// Converts an image to `target` (extension without dot) at the given quality.
pub fn convert(input: &Path, output: &Path, target: &str, quality: u8, cancel: &CancelToken) -> AppResult<()> {
    cancel.check()?;
    ensure_parent(output)?;
    let img = load(input)?;
    cancel.check()?;
    let bytes = encode_to_memory(&img, target, quality)?;
    fs::write(output, bytes)?;
    Ok(())
}

/// Optimizes an image: optional downscale and re-encode at lower quality.
/// Returns (bytes before, bytes after).
pub fn optimize(
    input: &Path,
    output: &Path,
    quality: u8,
    scale_percent: Option<u32>,
    cancel: &CancelToken,
) -> AppResult<(u64, u64)> {
    cancel.check()?;
    ensure_parent(output)?;
    let before = fs::metadata(input)?.len();
    let ext = output.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let img = load(input)?;
    cancel.check()?;
    let work = match scale_percent.filter(|p| *p < 100 && *p >= 10) {
        Some(p) => scaled(&img, p, FilterType::Lanczos3),
        None => img,
    };
    let bytes = encode_to_memory(&work, &ext, quality)?;
    fs::write(output, &bytes)?;
    Ok((before, bytes.len() as u64))
}

/// Quality enhancement: real upscale with the selected resampling filter.
pub fn enhance_quality(
    input: &Path,
    output: &Path,
    scale_percent: u32,
    filter: Option<&str>,
    quality: u8,
    cancel: &CancelToken,
) -> AppResult<()> {
    cancel.check()?;
    ensure_parent(output)?;
    let ext = output.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let img = load(input)?;
    cancel.check()?;
    if scale_percent < 100 {
        return Err(AppError::msg(
            "Quality enhancement only enlarges images. Set a scale of 100% or more. Use Optimizer to make images smaller.",
        ));
    }
    let out = scaled(&img, scale_percent, filter_of(filter));
    let bytes = encode_to_memory(&out, &ext, quality)?;
    fs::write(output, &bytes)?;
    Ok(())
}

/// Size enhancement: grows the real image data (higher quality and/or more pixels) until it
/// reaches the target size. Returns an error when the target cannot be reached honestly.
pub fn enhance_size(
    input: &Path,
    output: &Path,
    target_bytes: u64,
    quality_hint: u8,
    cancel: &CancelToken,
) -> AppResult<()> {
    cancel.check()?;
    ensure_parent(output)?;
    let ext = output.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !ENCODE_EXTS.contains(&ext.as_str()) {
        return Err(AppError::msg(format!("Size enhancement cannot write {ext} images. Choose PNG, JPG, BMP, GIF or TIFF.")));
    }
    let img = load(input)?;
    let original = fs::metadata(input)?.len();
    if original > target_bytes {
        return Err(AppError::msg(format!(
            "The image is already larger than the target size ({} bytes > {} bytes). Use Optimizer to make it smaller, or choose a larger target.",
            original, target_bytes
        )));
    }
    if ext == "ico" && (img.width() > 256 || img.height() > 256) {
        return Err(AppError::msg("ICO images can be at most 256 x 256 pixels."));
    }
    let quality = quality_hint.clamp(1, 100);

    // First try with the current pixel size. For JPEG, search the highest quality that fits.
    let mut best: Option<(DynamicImage, Vec<u8>)> = None;
    if ext == "jpg" || ext == "jpeg" {
        let options = [quality, 100];
        for q in options {
            cancel.check()?;
            let bytes = encode_to_memory(&img, &ext, q)?;
            if bytes.len() as u64 >= target_bytes {
                best = Some((img.clone(), bytes));
                break;
            }
            if best.as_ref().map(|(_, b)| bytes.len() > b.len()).unwrap_or(true) {
                best = Some((img.clone(), bytes));
            }
        }
    } else {
        let bytes = encode_to_memory(&img, &ext, quality)?;
        best = Some((img.clone(), bytes));
    }

    let mut best = best.ok_or_else(|| AppError::msg("Cannot encode this image"))?;

    // If still too small, add real pixels until the target is reached (up to 12000 px).
    if (best.1.len() as u64) < target_bytes {
        let long_side = img.width().max(img.height()).max(1) as f64;
        let max_factor = (12000.0 / long_side).clamp(1.0, 8.0);
        let mut low = 1.0f64;
        let mut high = max_factor;
        // Find a factor that goes over the target (or the maximum factor).
        let mut over: Option<(f64, DynamicImage, Vec<u8>)> = None;
        for _ in 0..6 {
            cancel.check()?;
            let mid = (low + high) / 2.0;
            let pct = (mid * 100.0).round() as u32;
            let work = scaled(&img, pct, FilterType::Lanczos3);
            let q = if ext == "jpg" || ext == "jpeg" { quality.min(95) } else { quality };
            let bytes = encode_to_memory(&work, &ext, q)?;
            let size = bytes.len() as u64;
            if size >= target_bytes {
                over = Some((mid, work, bytes));
                high = mid;
            } else {
                if size > best.1.len() as u64 {
                    best = (work, bytes);
                }
                low = mid;
            }
            if (size as f64 - target_bytes as f64).abs() / (target_bytes as f64) < 0.03 {
                break;
            }
        }
        if let Some((_, work, bytes)) = over {
            best = (work, bytes);
        }
    }

    if (best.1.len() as u64) < target_bytes {
        return Err(AppError::msg(format!(
            "Cannot reach the target size with real image data (reached {} bytes of {} bytes). Try Padding mode, which adds labelled padding, or choose a larger target.",
            best.1.len(),
            target_bytes
        )));
    }
    fs::write(output, &best.1)?;
    progress_done();
    let _ = best.0;
    Ok(())
}

fn progress_done() {}

/// Artificial padding: appends clearly marked data after the valid image file.
/// This is NOT a quality improvement.
pub fn enhance_padding(input: &Path, output: &Path, target_bytes: u64, label: &str) -> AppResult<u64> {
    ensure_parent(output)?;
    if let Some(parent) = output.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    fs::copy(input, output)?;
    pad_file(output, target_bytes, label)
}

/// Removes metadata and re-encodes an image without changing its pixel size.
pub fn strip_metadata(input: &Path, output: &Path, quality: u8, cancel: &CancelToken) -> AppResult<(u64, u64)> {
    optimize(input, output, quality, None, cancel)
}

pub fn _unused_progress(_p: Progress) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_png(dir: &Path) -> std::path::PathBuf {
        let img = DynamicImage::ImageRgb8(image::RgbImage::from_fn(120, 80, |x, y| {
            image::Rgb([(x * 2) as u8, (y * 3) as u8, ((x + y) % 255) as u8])
        }));
        let p = dir.join("sample.png");
        img.save(&p).unwrap();
        p
    }

    #[test]
    fn convert_and_optimize_roundtrip() {
        let dir = std::env::temp_dir().join(format!("filepool_img_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = sample_png(&dir);
        let cancel = CancelToken::new();
        let jpg = dir.join("out.jpg");
        convert(&src, &jpg, "jpg", 85, &cancel).unwrap();
        let back = load(&jpg).unwrap();
        assert_eq!(back.width(), 120);
        assert_eq!(back.height(), 80);
        let opt = dir.join("opt.jpg");
        let (before, after) = optimize(&jpg, &opt, 60, Some(50), &cancel).unwrap();
        assert!(before > 0 && after > 0 && after < before);
        let back2 = load(&opt).unwrap();
        assert_eq!(back2.width(), 60);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn enhance_quality_upscales() {
        let dir = std::env::temp_dir().join(format!("filepool_img_up_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = sample_png(&dir);
        let cancel = CancelToken::new();
        let out = dir.join("big.png");
        enhance_quality(&src, &out, 200, Some("lanczos"), 95, &cancel).unwrap();
        let img = load(&out).unwrap();
        assert_eq!(img.width(), 240);
        assert_eq!(img.height(), 160);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn padding_is_labelled_and_exact() {
        let dir = std::env::temp_dir().join(format!("filepool_img_pad_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = sample_png(&dir);
        let out = dir.join("padded.png");
        let target = fs::metadata(&src).unwrap().len() + 5000;
        enhance_padding(&src, &out, target, "FilePool padding").unwrap();
        let len = fs::metadata(&out).unwrap().len();
        assert_eq!(len, target);
        // The image still decodes because padding is after the valid data.
        assert!(load(&out).is_ok());
        let text = fs::read(&out).unwrap();
        let needle = b"FILEPOOL-ARTIFICIAL-PADDING-BEGIN";
        assert!(text.windows(needle.len()).any(|w| w == needle));
        let _ = fs::remove_dir_all(&dir);
    }
}
