//! RAR support: list, extract and test. RAR creation is not supported (no licensed writer).

use super::{ArchiveEntryInfo, ArchiveInfo, ExtractGuard};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::CancelToken;
use std::path::Path;
use unrar::error::UnrarError;
use unrar::Archive;

fn map_unrar(e: UnrarError) -> AppError {
    let text = e.to_string();
    let lower = text.to_lowercase();
    if lower.contains("password") {
        AppError::msg("This RAR archive is encrypted. Enter the correct password and try again.")
    } else if lower.contains("crc") || lower.contains("checksum") || lower.contains("corrupt") || lower.contains("damaged") {
        AppError::msg(format!("The RAR archive is corrupted or damaged ({text})."))
    } else {
        AppError::msg(format!("RAR error: {text}"))
    }
}

fn open_rar<'a>(path: &'a Path, password: &'a Option<String>) -> AppResult<Archive<'a>> {
    match password {
        Some(pw) if !pw.is_empty() => Ok(Archive::with_password(path, pw)),
        _ => Ok(Archive::new(path)),
    }
}

pub fn list(path: &Path, password: Option<&str>) -> AppResult<ArchiveInfo> {
    let pw_owned = password.map(|s| s.to_string());
    let archive = open_rar(path, &pw_owned)?;
    let listing = archive.open_for_listing().map_err(map_unrar)?;
    let mut entries = Vec::new();
    let mut total_size = 0u64;
    let mut encrypted = false;
    let mut truncated = false;
    let mut count = 0usize;
    for item in listing {
        let h = item.map_err(map_unrar)?;
        count += 1;
        total_size = total_size.saturating_add(h.unpacked_size);
        encrypted |= h.is_encrypted();
        if super::list_is_full(entries.len()) {
            truncated = true;
            continue;
        }
        entries.push(ArchiveEntryInfo {
            name: h.filename.to_string_lossy().replace('\\', "/"),
            size: h.unpacked_size,
            compressed_size: 0,
            is_dir: h.is_directory(),
            encrypted: h.is_encrypted(),
        });
    }
    Ok(ArchiveInfo {
        path: path.to_string_lossy().to_string(),
        format: "rar".into(),
        entry_count: count,
        entries,
        total_size,
        total_compressed: 0,
        encrypted,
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
    // Precheck on the declared sizes from the listing pass.
    if let Ok(info) = list(path, password) {
        guard.precheck(info.entry_count, info.total_size)?;
    }
    let pw_owned = password.map(|s| s.to_string());
    let archive = open_rar(path, &pw_owned)?;
    let mut cursor = archive.open_for_processing().map_err(map_unrar)?;
    loop {
        cancel.check()?;
        let header = match cursor.read_header().map_err(map_unrar)? {
            Some(h) => h,
            None => break,
        };
        let name = header.entry().filename.to_string_lossy().replace('\\', "/");
        if header.entry().is_directory() {
            guard.dir(&name)?;
            cursor = header.skip().map_err(map_unrar)?;
            continue;
        }
        if !header.entry().is_file() {
            guard.note_skip(&name, "not a regular file");
            cursor = header.skip().map_err(map_unrar)?;
            continue;
        }
        let target = match guard.file(&name)? {
            Some(t) => t,
            None => {
                cursor = header.skip().map_err(map_unrar)?;
                continue;
            }
        };
        cursor = header
            .extract_to(&target)
            .map_err(|e| map_unrar_password(e, password.is_some()))?;
        let written = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
        guard.add_bytes(written)?;
        progress(Progress::message(format!("Extracted {name}")));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

fn map_unrar_password(e: UnrarError, had_password: bool) -> AppError {
    let text = e.to_string();
    let lower = text.to_lowercase();
    if lower.contains("password") || lower.contains("crc") || lower.contains("checksum") {
        if had_password {
            AppError::msg("Cannot extract the RAR archive. The password is wrong or the data is corrupted.")
        } else {
            AppError::msg("This RAR archive is encrypted. Enter the password and try again.")
        }
    } else {
        AppError::msg(format!("RAR extraction failed: {text}"))
    }
}

pub fn test(
    path: &Path,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let pw_owned = password.map(|s| s.to_string());
    let archive = open_rar(path, &pw_owned)?;
    let mut cursor = archive.open_for_processing().map_err(map_unrar)?;
    let mut checked = 0usize;
    loop {
        cancel.check()?;
        let header = match cursor.read_header().map_err(map_unrar)? {
            Some(h) => h,
            None => break,
        };
        let name = header.entry().filename.to_string_lossy().to_string();
        cursor = if header.entry().is_file() {
            checked += 1;
            progress(Progress::message(format!("Checked {name}")));
            header.test().map_err(|e| map_unrar_password(e, password.is_some()))?
        } else {
            header.skip().map_err(map_unrar)?
        };
    }
    let _ = checked;
    progress(Progress::fraction(1.0));
    Ok(())
}
