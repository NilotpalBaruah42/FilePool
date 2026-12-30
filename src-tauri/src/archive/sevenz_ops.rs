//! 7z support: list, extract, test and create (LZMA2, optional AES-256 with header encryption).

use super::{ArchiveEntryInfo, ArchiveInfo, ExtractGuard};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::{collect_archive_inputs, ensure_parent, open_buffered, CancelToken};
use sevenz_rust2::encoder_options::{AesEncoderOptions, Lzma2Options};
use sevenz_rust2::{ArchiveReader, ArchiveWriter, ExtractLimits, Password};
use std::fs::File;
use std::path::Path;

fn password_of(password: Option<&str>) -> Password {
    match password {
        Some(p) if !p.is_empty() => Password::from(p),
        _ => Password::empty(),
    }
}

fn map_error(e: sevenz_rust2::Error) -> AppError {
    let text = e.to_string();
    let lower = text.to_lowercase();
    if lower.contains("password") || lower.contains("aes") || lower.contains("crc") || lower.contains("checksum") {
        AppError::msg(format!("Cannot read the 7z archive. The password is wrong or the data is corrupted ({text})."))
    } else if lower.contains("limit") || lower.contains("too many") || lower.contains("memory") {
        AppError::msg(format!("The 7z archive goes over the safety limits ({text})."))
    } else {
        AppError::msg(format!("7z error: {text}"))
    }
}

pub fn list(path: &Path, password: Option<&str>) -> AppResult<ArchiveInfo> {
    let reader = ArchiveReader::open(path, password_of(password)).map_err(map_error)?;
    let files = &reader.archive().files;
    let mut entries = Vec::new();
    let mut total_size = 0u64;
    let mut truncated = false;
    let mut any_name = false;
    for f in files {
        if super::list_is_full(entries.len()) {
            truncated = true;
            break;
        }
        let size = f.size();
        total_size = total_size.saturating_add(size);
        if !f.name().is_empty() {
            any_name = true;
        }
        entries.push(ArchiveEntryInfo {
            name: f.name().replace('\\', "/"),
            size,
            compressed_size: 0,
            is_dir: f.is_directory(),
            encrypted: false,
        });
    }
    // When no file names are visible, the header itself is encrypted.
    let header_encrypted = password.is_some() && files.iter().all(|f| f.name().is_empty());
    let _ = any_name;
    Ok(ArchiveInfo {
        path: path.to_string_lossy().to_string(),
        format: "7z".into(),
        entry_count: files.len(),
        entries,
        total_size,
        total_compressed: 0,
        encrypted: header_encrypted,
        truncated,
    })
}

pub fn extract(
    path: &Path,
    guard: &mut ExtractGuard,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    // Precheck declared sizes with a password-less metadata pass when possible.
    if let Ok(reader) = ArchiveReader::open(path, password_of(password)) {
        let total: u64 = reader.archive().files.iter().map(|f| f.size()).sum();
        guard.precheck(reader.archive().files.len(), total)?;
    }
    let file = File::open(path)?;
    let limits = ExtractLimits::new()
        .max_total_size(guard_limit_bytes(guard))
        .max_entries(guard_limit_entries(guard))
        .max_memory_kb(512 * 1024);
    let mut failure: Option<AppError> = None;
    let mut done_entries = 0usize;
    let pw = password_of(password);
    let dest_root = guard.root().to_path_buf();
    let result = sevenz_rust2::decompress_with_extract_fn_password_and_limits(
        file,
        &dest_root,
        pw,
        limits,
        |entry, reader, _dest_path| {
            if failure.is_some() {
                return Ok(false);
            }
            if cancel.is_cancelled() {
                failure = Some(AppError::Cancelled);
                return Ok(false);
            }
            let name = entry.name().replace('\\', "/");
            if entry.is_directory() {
                if let Err(e) = guard.dir(&name) {
                    failure = Some(e);
                    return Ok(false);
                }
                return Ok(true);
            }
            if !entry.has_stream() {
                return Ok(true);
            }
            let target = match guard.file(&name) {
                Ok(Some(t)) => t,
                Ok(None) => return Ok(true),
                Err(e) => {
                    failure = Some(e);
                    return Ok(false);
                }
            };
            let mut out = match File::create(&target) {
                Ok(f) => std::io::BufWriter::new(f),
                Err(e) => {
                    failure = Some(e.into());
                    return Ok(false);
                }
            };
            let res = super::pump(reader, &mut out, cancel, guard, &mut |_| {});
            if let Err(e) = res {
                failure = Some(e);
                return Ok(false);
            }
            use std::io::Write;
            if let Err(e) = out.flush() {
                failure = Some(e.into());
                return Ok(false);
            }
            done_entries += 1;
            progress(Progress::message(format!("Extracted {name}")));
            Ok(true)
        },
    );
    if let Some(e) = failure {
        return Err(e);
    }
    result.map_err(map_error)?;
    let _ = done_entries;
    progress(Progress::fraction(1.0));
    Ok(())
}

// The sevenz extract_fn owns the guard, so it cannot read its private limits; the caller
// enforces the same limits again through guard.add_bytes and guard.check_count. The library
// limits below are only a second line of defense.
fn guard_limit_bytes(guard: &ExtractGuard) -> u64 {
    guard.library_limit_bytes()
}

fn guard_limit_entries(guard: &ExtractGuard) -> usize {
    guard.library_limit_entries()
}

pub fn test(
    path: &Path,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let mut reader = ArchiveReader::open(path, password_of(password)).map_err(map_error)?;
    let count = reader.archive().files.len().max(1);
    let mut checked = 0usize;
    let mut buf = vec![0u8; 256 * 1024];
    reader
        .for_each_entries(|entry, data| {
            if cancel.is_cancelled() {
                return Err(sevenz_rust2::Error::from(std::io::Error::new(std::io::ErrorKind::Interrupted, "Cancelled by user")));
            }
            loop {
                let n = data.read(&mut buf).map_err(sevenz_rust2::Error::from)?;
                if n == 0 {
                    break;
                }
            }
            checked += 1;
            progress(Progress::fraction(checked as f32 / count as f32));
            let _ = entry;
            Ok(true)
        })
        .map_err(|e| {
            if cancel.is_cancelled() {
                AppError::Cancelled
            } else {
                map_error(e)
            }
        })?;
    progress(Progress::fraction(1.0));
    Ok(())
}

pub fn create(
    inputs: &[std::path::PathBuf],
    output: &Path,
    password: Option<&str>,
    level: i64,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    ensure_parent(output)?;
    let items = collect_archive_inputs(inputs, Some(output))?;
    let mut writer = ArchiveWriter::create(output).map_err(map_error)?;
    match password {
        Some(pw) if !pw.is_empty() => {
            writer.set_content_methods(vec![
                AesEncoderOptions::new(Password::from(pw)).into(),
                Lzma2Options::from_level(level.clamp(0, 9) as u32).into(),
            ]);
            writer.set_encrypt_header(true);
        }
        _ => {
            writer.set_content_methods(vec![Lzma2Options::from_level(level.clamp(0, 9) as u32).into()]);
        }
    }
    let count = items.len().max(1);
    for (i, (src, name)) in items.iter().enumerate() {
        cancel.check()?;
        let entry = sevenz_rust2::ArchiveEntry::from_path(src, name.clone());
        if src.is_dir() {
            writer
                .push_archive_entry::<File>(entry, None)
                .map_err(|e| map_error(e.into()))?;
        } else {
            let f = open_buffered(src)?;
            writer.push_archive_entry(entry, Some(f)).map_err(|e| map_error(e.into()))?;
        }
        progress(Progress::fraction((i + 1) as f32 / count as f32));
    }
    writer.finish().map_err(|e| AppError::msg(format!("Cannot finish the 7z archive: {e}")))?;
    progress(Progress::fraction(1.0));
    Ok(())
}
