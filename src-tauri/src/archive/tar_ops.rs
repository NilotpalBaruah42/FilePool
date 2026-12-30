//! TAR family support: tar, tar.gz, tar.xz, tar.bz2 and single-file gz, bz2, xz.

use super::{archive_stem, pump, ArchiveEntryInfo, ArchiveInfo, ExtractGuard};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::{collect_archive_inputs, ensure_parent, open_buffered, CancelToken};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};

fn is_single_stream(format: &str) -> bool {
    matches!(format, "gz" | "bz2" | "xz")
}

fn has_password(password: Option<&str>) -> AppResult<()> {
    if password.filter(|p| !p.is_empty()).is_some() {
        Err(AppError::msg(
            "Password protection is not supported for tar, gz, bz2 or xz. Use ZIP or 7z for encrypted archives.",
        ))
    } else {
        Ok(())
    }
}

fn wrap_decoder<'a>(format: &str, reader: Box<dyn Read + 'a>) -> AppResult<Box<dyn Read + 'a>> {
    Ok(match format {
        "gz" | "tar.gz" => Box::new(flate2::read::GzDecoder::new(reader)),
        "bz2" | "tar.bz2" => Box::new(bzip2::read::BzDecoder::new(reader)),
        "xz" | "tar.xz" => Box::new(xz2::read::XzDecoder::new(reader)),
        "tar" => reader,
        other => return Err(AppError::msg(format!("Unsupported archive format: {other}"))),
    })
}

fn open_decoded_reader<'a>(path: &Path, format: &str) -> AppResult<Box<dyn Read + 'a>> {
    let file = File::open(path)?;
    let buffered: Box<dyn Read + 'a> = Box::new(BufReader::with_capacity(256 * 1024, file));
    wrap_decoder(format, buffered)
}

fn wrap_encoder<'a>(format: &str, writer: Box<dyn Write + 'a>, level: i64) -> AppResult<Box<dyn Write + 'a>> {
    let level = level.clamp(0, 9);
    Ok(match format {
        "tar.gz" => Box::new(flate2::write::GzEncoder::new(writer, flate2::Compression::new(level as u32))),
        "tar.bz2" => Box::new(bzip2::write::BzEncoder::new(writer, bzip2::Compression::new(level as u32))),
        "tar.xz" => Box::new(xz2::write::XzEncoder::new(writer, level as u32)),
        "tar" => writer,
        "gz" => Box::new(flate2::write::GzEncoder::new(writer, flate2::Compression::new(level as u32))),
        "bz2" => Box::new(bzip2::write::BzEncoder::new(writer, bzip2::Compression::new(level as u32))),
        "xz" => Box::new(xz2::write::XzEncoder::new(writer, level as u32)),
        other => return Err(AppError::msg(format!("Unsupported archive format: {other}"))),
    })
}

pub fn list(path: &Path, format: &str) -> AppResult<ArchiveInfo> {
    let file_size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let mut entries = Vec::new();
    let mut total_size = 0u64;
    let mut truncated = false;

    if is_single_stream(format) {
        let mut reader = open_decoded_reader(path, format)?;
        let mut buf = vec![0u8; 256 * 1024];
        let mut size = 0u64;
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            size = size.saturating_add(n as u64);
        }
        total_size = size;
        entries.push(ArchiveEntryInfo {
            name: archive_stem(path),
            size,
            compressed_size: file_size,
            is_dir: false,
            encrypted: false,
        });
    } else {
        let reader = open_decoded_reader(path, format)?;
        let mut archive = tar::Archive::new(reader);
        let iter = archive.entries().map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
        let mut count = 0usize;
        for item in iter {
            let entry = item.map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
            count += 1;
            let size = entry.size();
            total_size = total_size.saturating_add(size);
            if super::list_is_full(entries.len()) {
                truncated = true;
                continue;
            }
            let name = entry
                .path()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| String::from_utf8_lossy(&entry.path_bytes()).to_string());
            entries.push(ArchiveEntryInfo {
                name,
                size,
                compressed_size: 0,
                is_dir: entry.header().entry_type().is_dir(),
                encrypted: false,
            });
            let _ = count;
        }
    }

    Ok(ArchiveInfo {
        path: path.to_string_lossy().to_string(),
        format: format.to_string(),
        entry_count: entries.len(),
        entries,
        total_size,
        total_compressed: file_size,
        encrypted: false,
        truncated,
    })
}

pub fn extract(
    path: &Path,
    format: &str,
    guard: &mut ExtractGuard,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    if is_single_stream(format) {
        let out_name = archive_stem(path);
        let target = match guard.file(&out_name)? {
            Some(t) => t,
            None => return Ok(()),
        };
        let mut reader = open_decoded_reader(path, format)?;
        let mut out = BufWriter::new(File::create(&target)?);
        pump(&mut *reader, &mut out, cancel, guard, &mut |_| {})?;
        out.flush()?;
        progress(Progress::message(format!("Extracted {out_name}")));
        progress(Progress::fraction(1.0));
        return Ok(());
    }

    let reader = open_decoded_reader(path, format)?;
    let mut archive = tar::Archive::new(reader);
    let iter = archive.entries().map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
    for item in iter {
        cancel.check()?;
        let mut entry = item.map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
        let name = entry
            .path()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| String::from_utf8_lossy(&entry.path_bytes()).to_string());
        let entry_type = entry.header().entry_type();
        if entry_type.is_symlink() || entry_type.is_hard_link() || entry_type.is_character_special() || entry_type.is_block_special() || entry_type.is_fifo() {
            guard.note_skip(&name, "links and special files are not extracted");
            continue;
        }
        if entry_type.is_dir() {
            guard.dir(&name)?;
            continue;
        }
        if entry_type.is_pax_global_extensions() || entry_type.is_pax_local_extensions() || entry_type.is_gnu_longname() || entry_type.is_gnu_longlink() {
            continue;
        }
        let target = match guard.file(&name)? {
            Some(t) => t,
            None => continue,
        };
        let mut out = BufWriter::new(File::create(&target)?);
        pump(&mut entry, &mut out, cancel, guard, &mut |_| {})?;
        out.flush()?;
        progress(Progress::message(format!("Extracted {name}")));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

pub fn test(path: &Path, format: &str, cancel: &CancelToken, progress: &mut dyn FnMut(Progress)) -> AppResult<()> {
    let mut buf = vec![0u8; 256 * 1024];
    if is_single_stream(format) {
        let mut reader = open_decoded_reader(path, format)?;
        loop {
            cancel.check()?;
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
        }
        progress(Progress::fraction(1.0));
        return Ok(());
    }
    let reader = open_decoded_reader(path, format)?;
    let mut archive = tar::Archive::new(reader);
    let iter = archive.entries().map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
    for item in iter {
        cancel.check()?;
        let mut entry = item.map_err(|e| AppError::msg(format!("Cannot read TAR archive: {e}")))?;
        let name = entry
            .path()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| "entry".into());
        if entry.header().entry_type().is_file() {
            loop {
                let n = entry.read(&mut buf)?;
                if n == 0 {
                    break;
                }
            }
        }
        progress(Progress::message(format!("Checked {name}")));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

pub fn create(
    format: &str,
    inputs: &[PathBuf],
    output: &Path,
    password: Option<&str>,
    level: i64,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    has_password(password)?;
    ensure_parent(output)?;
    let items = collect_archive_inputs(inputs, Some(output))?;

    if is_single_stream(format) {
        let files: Vec<_> = items.iter().filter(|(p, _)| p.is_file()).collect();
        if items.len() != 1 || files.len() != 1 {
            return Err(AppError::msg(format!(
                "The .{format} format compresses one file only. To compress folders or several files, choose tar.{format} or ZIP."
            )));
        }
        let src = &files[0].0;
        let mut reader = open_buffered(src)?;
        let total = std::fs::metadata(src).map(|m| m.len()).unwrap_or(0).max(1);
        let file = File::create(output)?;
        let mut encoder = wrap_encoder(format, Box::new(BufWriter::new(file)), level)?;
        let mut buf = vec![0u8; 256 * 1024];
        let mut done = 0u64;
        let mut last = 0u64;
        loop {
            cancel.check()?;
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            encoder.write_all(&buf[..n])?;
            done += n as u64;
            if done - last >= 1024 * 1024 {
                last = done;
                progress(Progress::fraction(done as f32 / total as f32));
            }
        }
        encoder.flush()?;
        drop(encoder);
        progress(Progress::fraction(1.0));
        return Ok(());
    }

    let file = File::create(output)?;
    let encoder = wrap_encoder(format, Box::new(BufWriter::new(file)), level)?;
    let mut builder = tar::Builder::new(encoder);
    builder.follow_symlinks(false);
    let count = items.len().max(1);
    for (i, (src, name)) in items.iter().enumerate() {
        cancel.check()?;
        if src.is_dir() {
            builder
                .append_dir(name.trim_end_matches('/'), src)
                .map_err(|e| AppError::msg(format!("Cannot add folder {name}: {e}")))?;
        } else {
            let mut f = open_buffered(src)?;
            builder
                .append_data(&mut tar::Header::new_gnu(), name, &mut f)
                .map_err(|e| AppError::msg(format!("Cannot add {name}: {e}")))?;
        }
        progress(Progress::fraction((i + 1) as f32 / count as f32));
    }
    let mut encoder = builder.into_inner().map_err(|e| AppError::msg(format!("Cannot finish the archive: {e}")))?;
    encoder.flush()?;
    drop(encoder);
    progress(Progress::fraction(1.0));
    Ok(())
}
