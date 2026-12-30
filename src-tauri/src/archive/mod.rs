//! Archive engine: list, extract, test and create. All formats go through a shared
//! extraction guard that enforces path safety, count/size/ratio limits and disk space.

use crate::error::{AppError, AppResult};
use crate::types::{ArchiveLimits, Progress};
use crate::util::{sanitize_entry_path, unique_output_path, CancelToken};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use crate::deps::SevenZipTool;
use std::path::{Path, PathBuf};

pub mod rar_ops;
pub mod sevenz_ops;
pub mod sevenzip_cli;
pub mod tar_ops;
pub mod zip_ops;

pub const CREATE_FORMATS: &[&str] = &["zip", "7z", "tar", "tar.gz", "tar.xz", "tar.bz2", "gz", "bz2", "xz"];
pub const EXTRACT_FORMATS: &[&str] = &["zip", "7z", "rar", "tar", "tar.gz", "tar.xz", "tar.bz2", "gz", "bz2", "xz"];

const MAX_LIST_ENTRIES: usize = 20_000;
/// The compression-ratio rule only applies above this size, so small text archives stay usable.
const RATIO_MIN_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ArchiveEntryInfo {
    pub name: String,
    pub size: u64,
    pub compressed_size: u64,
    pub is_dir: bool,
    pub encrypted: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ArchiveInfo {
    pub path: String,
    pub format: String,
    pub entries: Vec<ArchiveEntryInfo>,
    pub entry_count: usize,
    pub total_size: u64,
    pub total_compressed: u64,
    pub encrypted: bool,
    pub truncated: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ExtractSummary {
    pub output_dir: String,
    pub files: usize,
    pub dirs: usize,
    pub bytes: u64,
    pub skipped: Vec<String>,
}

/// Finds the archive format from the file name. Returns None when the file is not an archive.
pub fn detect_format(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_string_lossy().to_lowercase();
    const TABLE: &[(&str, &str)] = &[
        (".tar.gz", "tar.gz"),
        (".tar.xz", "tar.xz"),
        (".tar.bz2", "tar.bz2"),
        (".tgz", "tar.gz"),
        (".txz", "tar.xz"),
        (".tbz2", "tar.bz2"),
        (".tbz", "tar.bz2"),
        (".zip", "zip"),
        (".7z", "7z"),
        (".rar", "rar"),
        (".tar", "tar"),
        (".gz", "gz"),
        (".bz2", "bz2"),
        (".xz", "xz"),
    ];
    for (suffix, fmt) in TABLE {
        if name.ends_with(suffix) {
            return Some((*fmt).to_string());
        }
    }
    None
}

/// File name stem with the archive suffix removed (for default extraction folders).
pub fn archive_stem(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "archive".into());
    let lower = name.to_lowercase();
    const SUFFIXES: &[&str] = &[
        ".tar.gz", ".tar.xz", ".tar.bz2", ".tgz", ".txz", ".tbz2", ".tbz", ".zip", ".7z", ".rar", ".tar", ".gz", ".bz2", ".xz",
    ];
    for s in SUFFIXES {
        if lower.ends_with(s) && name.len() > s.len() {
            return name[..name.len() - s.len()].to_string();
        }
    }
    name
}

fn password_opt(password: Option<&str>) -> Option<&str> {
    password.filter(|p| !p.is_empty())
}

// ---------------------------------------------------------------------------
// Extraction guard
// ---------------------------------------------------------------------------

/// Shared state for a single extraction. Every entry name must pass through it.
pub struct ExtractGuard {
    root: PathBuf,
    root_canon: PathBuf,
    limits: ArchiveLimits,
    overwrite: bool,
    archive_size: u64,
    free_bytes: u64,
    entries: usize,
    files: usize,
    dirs: usize,
    bytes: u64,
    skipped: Vec<String>,
}

impl ExtractGuard {
    pub fn new(dest: &Path, limits: ArchiveLimits, overwrite: bool, archive_size: u64) -> AppResult<Self> {
        fs::create_dir_all(dest)?;
        let root_canon = fs::canonicalize(dest)?;
        let free_bytes = fs2::available_space(dest).unwrap_or(u64::MAX);
        Ok(ExtractGuard {
            root: root_canon.clone(),
            root_canon,
            limits,
            overwrite,
            archive_size,
            free_bytes,
            entries: 0,
            files: 0,
            dirs: 0,
            bytes: 0,
            skipped: Vec::new(),
        })
    }

    /// Checks the declared totals before any data is written.
    pub fn precheck(&self, entry_count: usize, total_uncompressed: u64) -> AppResult<()> {
        if entry_count > self.limits.max_entries {
            return Err(AppError::msg(format!(
                "Archive has too many entries ({entry_count}). The limit is {}.",
                self.limits.max_entries
            )));
        }
        if total_uncompressed > self.limits.max_total_bytes {
            return Err(AppError::msg(self.size_message(total_uncompressed)));
        }
        if total_uncompressed > RATIO_MIN_BYTES && self.archive_size > 0 {
            let ratio = total_uncompressed / self.archive_size.max(1);
            if ratio > self.limits.max_ratio {
                return Err(AppError::msg(format!(
                    "Archive looks like a decompression bomb (ratio {ratio}:1). The limit is {}:1.",
                    self.limits.max_ratio
                )));
            }
        }
        if total_uncompressed > self.free_bytes {
            return Err(AppError::msg(format!(
                "Not enough free disk space. The archive needs {} bytes when extracted.",
                total_uncompressed
            )));
        }
        Ok(())
    }

    fn size_message(&self, total: u64) -> String {
        format!(
            "Archive expands to more than the allowed limit ({} bytes > {} bytes). Raise the limit in Settings if you trust this archive.",
            total, self.limits.max_total_bytes
        )
    }

    fn check_count(&mut self) -> AppResult<()> {
        self.entries += 1;
        if self.entries > self.limits.max_entries {
            return Err(AppError::msg(format!(
                "Archive has more entries than the limit ({}).",
                self.limits.max_entries
            )));
        }
        Ok(())
    }

    /// Validates a relative path and makes sure the target stays inside the destination.
    fn resolve(&self, raw: &str) -> AppResult<PathBuf> {
        let rel = sanitize_entry_path(raw, self.limits.max_depth)?;
        Ok(self.root.join(rel))
    }

    /// Creates a directory entry. Existing directories are reused.
    pub fn dir(&mut self, raw: &str) -> AppResult<()> {
        let target = self.resolve(raw)?;
        if target.exists() && fs::symlink_metadata(&target)?.file_type().is_symlink() {
            return Err(AppError::msg(format!("Refusing to extract through a symbolic link: {raw}")));
        }
        self.check_count()?;
        fs::create_dir_all(&target)?;
        let canon = fs::canonicalize(&target)?;
        if !canon.starts_with(&self.root_canon) {
            return Err(AppError::msg(format!("Refusing to extract outside the destination folder: {raw}")));
        }
        self.dirs += 1;
        Ok(())
    }

    /// Prepares a file target. Returns None when the entry must be skipped.
    pub fn file(&mut self, raw: &str) -> AppResult<Option<PathBuf>> {
        let target = self.resolve(raw)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
            let canon = fs::canonicalize(parent)?;
            if !canon.starts_with(&self.root_canon) {
                return Err(AppError::msg(format!("Refusing to extract outside the destination folder: {raw}")));
            }
        }
        self.check_count()?;
        if target.exists() {
            let meta = fs::symlink_metadata(&target)?;
            if meta.file_type().is_symlink() {
                return Err(AppError::msg(format!("Refusing to overwrite a symbolic link: {raw}")));
            }
            if meta.is_dir() {
                if self.overwrite {
                    // A folder with the same name as a file entry cannot be replaced safely.
                    return Err(AppError::msg(format!("Cannot overwrite a folder with a file: {raw}")));
                }
                self.note_skip(raw, "a folder with this name already exists");
                return Ok(None);
            }
            if self.overwrite {
                if meta.permissions().readonly() {
                    let mut p = meta.permissions();
                    p.set_readonly(false);
                    let _ = fs::set_permissions(&target, p);
                }
                fs::remove_file(&target)?;
            } else {
                let parent = target.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| self.root.clone());
                let stem = target.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
                let ext = target.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_default();
                return Ok(Some(unique_output_path(&parent, &stem, &ext, false)));
            }
        }
        self.files += 1;
        Ok(Some(target))
    }

    pub fn note_skip(&mut self, raw: &str, why: &str) {
        if self.skipped.len() < 50 {
            self.skipped.push(format!("{raw}: {why}"));
        }
    }

    /// Number of regular files placed in the destination so far.
    pub fn file_count(&self) -> usize {
        self.files
    }

    /// Moves or copies an already-extracted file (from a staging folder) into the destination.
    /// The entry name goes through the same path checks, limits and overwrite policy as any
    /// other extraction. Returns false when the entry was skipped.
    pub fn import_file(&mut self, raw: &str, src: &Path, cancel: &CancelToken) -> AppResult<bool> {
        if !src.is_file() {
            return Ok(false);
        }
        let target = match self.file(raw)? {
            Some(t) => t,
            None => return Ok(false),
        };
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        match fs::rename(src, &target) {
            Ok(()) => {
                let len = fs::metadata(&target)?.len();
                self.add_bytes(len)?;
            }
            Err(_) => {
                let mut reader = fs::File::open(src)?;
                let mut writer = fs::File::create(&target)?;
                pump(&mut reader, &mut writer, cancel, self, &mut |_| {})?;
                use std::io::Write;
                writer.flush()?;
            }
        }
        Ok(true)
    }

    /// Adds written bytes and enforces size, ratio and disk-space limits on the fly.
    pub fn add_bytes(&mut self, n: u64) -> AppResult<()> {
        self.bytes += n;
        if self.bytes > self.limits.max_total_bytes {
            return Err(AppError::msg(self.size_message(self.bytes)));
        }
        if self.bytes > RATIO_MIN_BYTES && self.archive_size > 0 {
            let ratio = self.bytes / self.archive_size.max(1);
            if ratio > self.limits.max_ratio {
                return Err(AppError::msg(format!(
                    "Archive looks like a decompression bomb (ratio {ratio}:1). The limit is {}:1.",
                    self.limits.max_ratio
                )));
            }
        }
        if self.bytes > self.free_bytes {
            return Err(AppError::msg("Not enough free disk space to extract this archive."));
        }
        Ok(())
    }

    pub fn skipped_list(&self) -> &[String] {
        &self.skipped
    }

    /// Destination root folder (used by the 7z helper, which needs a base directory).
    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn library_limit_bytes(&self) -> u64 {
        self.limits.max_total_bytes
    }

    pub fn library_limit_entries(&self) -> usize {
        self.limits.max_entries
    }

    pub fn finish(self) -> ExtractSummary {
        ExtractSummary {
            output_dir: self.root.to_string_lossy().to_string(),
            files: self.files,
            dirs: self.dirs,
            bytes: self.bytes,
            skipped: self.skipped,
        }
    }
}

/// Copies extracted data with cancellation, limit checks and byte callbacks.
pub fn pump(
    reader: &mut dyn Read,
    writer: &mut dyn Write,
    cancel: &CancelToken,
    guard: &mut ExtractGuard,
    on_bytes: &mut dyn FnMut(u64),
) -> AppResult<u64> {
    let mut buf = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        cancel.check()?;
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n])?;
        guard.add_bytes(n as u64)?;
        total += n as u64;
        on_bytes(total);
    }
    Ok(total)
}

// ---------------------------------------------------------------------------
// Public dispatch
// ---------------------------------------------------------------------------

pub fn list(path: &Path, password: Option<&str>) -> AppResult<ArchiveInfo> {
    let format = detect_format(path).ok_or_else(|| AppError::msg("This file is not a supported archive"))?;
    if !path.exists() {
        return Err(AppError::msg(format!("Archive not found: {}", path.display())));
    }
    let pw = password_opt(password);
    match format.as_str() {
        "zip" => zip_ops::list(path),
        "7z" => sevenz_ops::list(path, pw),
        "rar" => rar_ops::list(path, pw),
        _ => tar_ops::list(path, &format),
    }
}

/// Extracts an archive. `sevenzip` is the resolved 7-Zip tool (optional): when present it is
/// used for RAR archives, otherwise the built-in unrar reader is the fallback.
pub fn extract(
    path: &Path,
    dest: &Path,
    password: Option<&str>,
    limits: &ArchiveLimits,
    overwrite: bool,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
    sevenzip: Option<&SevenZipTool>,
) -> AppResult<ExtractSummary> {
    let format = detect_format(path).ok_or_else(|| AppError::msg("This file is not a supported archive"))?;
    if !path.exists() {
        return Err(AppError::msg(format!("Archive not found: {}", path.display())));
    }
    let archive_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let pw = password_opt(password);
    let mut guard = ExtractGuard::new(dest, limits.clone(), overwrite, archive_size)?;
    match format.as_str() {
        "zip" => zip_ops::extract(path, &mut guard, pw, cancel, progress)?,
        "7z" => sevenz_ops::extract(path, &mut guard, pw, cancel, progress)?,
        "rar" => match sevenzip {
            Some(z) => sevenzip_cli::extract(z, path, &mut guard, pw, cancel, progress)?,
            None => {
                let declared = rar_ops::list(path, pw).map(|i| i.entry_count).unwrap_or(0);
                let declared_files = rar_ops::list(path, pw).map(|i| i.entries.iter().filter(|e| !e.is_dir).count()).unwrap_or(0);
                let _ = declared;
                rar_ops::extract(path, &mut guard, pw, cancel, progress)?;
                if declared_files > 0 && guard.file_count() == 0 {
                    return Err(AppError::msg("The RAR archive was opened, but no files were extracted. It may be encrypted, damaged or empty."));
                }
            }
        },
        _ => tar_ops::extract(path, &format, &mut guard, cancel, progress)?,
    }
    Ok(guard.finish())
}

/// Tests an archive. RAR archives go through 7-Zip when available, otherwise built-in unrar.
pub fn test(
    path: &Path,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
    sevenzip: Option<&SevenZipTool>,
) -> AppResult<()> {
    let format = detect_format(path).ok_or_else(|| AppError::msg("This file is not a supported archive"))?;
    if !path.exists() {
        return Err(AppError::msg(format!("Archive not found: {}", path.display())));
    }
    let pw = password_opt(password);
    match format.as_str() {
        "zip" => zip_ops::test(path, pw, cancel, progress),
        "7z" => sevenz_ops::test(path, pw, cancel, progress),
        "rar" => match sevenzip {
            Some(z) => sevenzip_cli::test(z, path, pw, cancel, progress),
            None => rar_ops::test(path, pw, cancel, progress),
        },
        _ => tar_ops::test(path, &format, cancel, progress),
    }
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
    let format = format.to_lowercase();
    if !CREATE_FORMATS.contains(&format.as_str()) {
        return Err(AppError::msg(format!("Creating {format} archives is not supported")));
    }
    let pw = password_opt(password);
    let level = level.clamp(0, 9);
    match format.as_str() {
        "zip" => zip_ops::create(inputs, output, pw, level, cancel, progress),
        "7z" => sevenz_ops::create(inputs, output, pw, level, cancel, progress),
        _ => tar_ops::create(&format, inputs, output, pw, level, cancel, progress),
    }
}

/// Used by the list implementations to stop after a safe number of entries.
pub(crate) fn list_is_full(count: usize) -> bool {
    count >= MAX_LIST_ENTRIES
}
