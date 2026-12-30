//! Small shared helpers: cancellation, safe paths, streaming copy, naming.

use crate::error::{AppError, AppResult};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Default)]
pub struct CancelToken {
    flag: Arc<AtomicBool>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
    pub fn check(&self) -> AppResult<()> {
        if self.is_cancelled() {
            Err(AppError::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub fn now_unix() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn with_suffix(base: &Path, n: u32) -> PathBuf {
    let stem = base.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = base.extension().map(|s| s.to_string_lossy().to_string());
    let name = match ext {
        Some(e) if !e.is_empty() => format!("{stem} ({n}).{e}"),
        _ => format!("{stem} ({n})"),
    };
    base.with_file_name(name)
}

/// Returns `dir/stem.ext`. If that file exists and `overwrite` is false, adds " (1)", " (2)"...
/// This guarantees originals are never overwritten unless the user explicitly allows it.
pub fn unique_output_path(dir: &Path, stem: &str, ext: &str, overwrite: bool) -> PathBuf {
    let file_name = if ext.is_empty() { stem.to_string() } else { format!("{stem}.{ext}") };
    let base = dir.join(file_name);
    if overwrite || !base.exists() {
        return base;
    }
    (1..10_000).map(|n| with_suffix(&base, n)).find(|p| !p.exists()).unwrap_or(base)
}

/// Builds a path that does not overwrite its input file even when overwrite is allowed.
pub fn safe_output_path(dir: &Path, input: &Path, ext: &str, overwrite: bool) -> PathBuf {
    let stem = input.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "output".into());
    let candidate = dir.join(if ext.is_empty() { stem.clone() } else { format!("{stem}.{ext}") });
    let same_as_input = paths_equal(&candidate, input);
    unique_output_path(dir, &stem, ext, overwrite && !same_as_input)
}

pub fn paths_equal(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => {
            let na = a.to_string_lossy().to_lowercase().replace('/', "\\");
            let nb = b.to_string_lossy().to_lowercase().replace('/', "\\");
            na == nb
        }
    }
}

pub fn ensure_parent(path: &Path) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)?;
        }
    }
    Ok(())
}

/// Validates an archive entry name and turns it into a safe relative path.
/// Rejects absolute paths, parent traversal, Windows-invalid names and deep nesting.
pub fn sanitize_entry_path(raw: &str, depth_limit: usize) -> AppResult<PathBuf> {
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim_matches('/');
    if trimmed.is_empty() {
        return Err(AppError::msg("Archive contains an entry with an empty name"));
    }
    if raw.contains('\0') {
        return Err(AppError::msg("Archive entry name contains a NUL character"));
    }
    let bytes = raw.as_bytes();
    if raw.starts_with('/') || raw.starts_with('\\') || (bytes.len() >= 2 && bytes[1] == b':') {
        return Err(AppError::msg(format!("Unsafe absolute path in archive: {raw}")));
    }
    let mut out = PathBuf::new();
    let mut depth = 0usize;
    for part in trimmed.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(AppError::msg(format!("Unsafe parent path in archive: {raw}")));
        }
        if part.contains(':') || part.contains('*') || part.contains('?') || part.contains('"') || part.contains('<') || part.contains('>') || part.contains('|') {
            return Err(AppError::msg(format!("Unsafe character in archive entry: {raw}")));
        }
        if part.ends_with('.') || part.ends_with(' ') || part.chars().any(|c| (c as u32) < 32) {
            return Err(AppError::msg(format!("Unsafe entry name in archive: {raw}")));
        }
        let upper = part.to_uppercase();
        let base = upper.split('.').next().unwrap_or("");
        let reserved = matches!(base, "CON" | "PRN" | "AUX" | "NUL")
            || ((base.starts_with("COM") || base.starts_with("LPT")) && base.len() == 4 && base.as_bytes()[3].is_ascii_digit());
        if reserved {
            return Err(AppError::msg(format!("Reserved device name in archive entry: {raw}")));
        }
        depth += 1;
        if depth > depth_limit.max(1) {
            return Err(AppError::msg(format!("Archive entry is nested too deeply: {raw}")));
        }
        out.push(part);
    }
    if out.as_os_str().is_empty() {
        return Err(AppError::msg(format!("Invalid archive entry name: {raw}")));
    }
    // Final sanity check: the path must be relative and contain only normal components.
    if out.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(AppError::msg(format!("Unsafe path in archive: {raw}")));
    }
    Ok(out)
}

/// Copies a stream in bounded chunks, reporting bytes and checking cancellation.
pub fn copy_stream<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    cancel: &CancelToken,
    mut on_bytes: impl FnMut(u64),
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
        total += n as u64;
        on_bytes(total);
    }
    Ok(total)
}

pub fn read_text(path: &Path) -> AppResult<String> {
    let bytes = fs::read(path)?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

/// Appends zero padding with explicit markers. Used only in the clearly labelled
/// "Artificial padding" mode. Never pretends to add quality.
pub fn pad_file(path: &Path, target_bytes: u64, label: &str) -> AppResult<u64> {
    let current = fs::metadata(path)?.len();
    if current > target_bytes {
        return Err(AppError::msg(format!(
            "File is already larger than the target size ({} bytes > {} bytes). Padding can only increase size.",
            current, target_bytes
        )));
    }
    if current == target_bytes {
        return Ok(0);
    }
    let remaining = target_bytes - current;
    let begin = format!("\nFILEPOOL-ARTIFICIAL-PADDING-BEGIN {label}\n");
    let end = "\nFILEPOOL-ARTIFICIAL-PADDING-END\n";
    if remaining < (begin.len() + end.len()) as u64 {
        return Err(AppError::msg("Target size is too close to the current size to add the padding marker"));
    }
    let mut f = fs::OpenOptions::new().append(true).open(path)?;
    f.write_all(begin.as_bytes())?;
    let zero_len = remaining - (begin.len() + end.len()) as u64;
    let zeros = vec![0u8; 64 * 1024];
    let mut left = zero_len;
    while left > 0 {
        let n = left.min(zeros.len() as u64) as usize;
        f.write_all(&zeros[..n])?;
        left -= n as u64;
    }
    f.write_all(end.as_bytes())?;
    f.flush()?;
    Ok(remaining)
}

pub fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}

/// Collects files for archiving. Directories are expanded recursively.
/// Returns (source path, entry name) pairs. `excluded` is skipped (e.g. the output archive).
pub fn collect_archive_inputs(inputs: &[PathBuf], excluded: Option<&Path>) -> AppResult<Vec<(PathBuf, String)>> {
    let mut out = Vec::new();
    for input in inputs {
        if !input.exists() {
            return Err(AppError::msg(format!("Input not found: {}", input.display())));
        }
        if excluded.map(|e| paths_equal(e, input)).unwrap_or(false) {
            continue;
        }
        if input.is_dir() {
            let base_name = input
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "folder".into());
            collect_dir(input, &base_name, excluded, &mut out)?;
        } else {
            let name = input
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .ok_or_else(|| AppError::msg(format!("Input has no file name: {}", input.display())))?;
            out.push((input.clone(), name));
        }
    }
    if out.is_empty() {
        return Err(AppError::msg("No input files to archive"));
    }
    Ok(out)
}

fn collect_dir(dir: &Path, prefix: &str, excluded: Option<&Path>, out: &mut Vec<(PathBuf, String)>) -> AppResult<()> {
    out.push((dir.to_path_buf(), prefix.to_string()));
    let mut entries: Vec<_> = fs::read_dir(dir)?.collect::<Result<Vec<_>, _>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        if excluded.map(|e| paths_equal(e, &path)).unwrap_or(false) {
            continue;
        }
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            // Symlinks are not followed while archiving.
            continue;
        }
        let name = format!("{}/{}", prefix, entry.file_name().to_string_lossy());
        if meta.is_dir() {
            collect_dir(&path, &name, excluded, out)?;
        } else if meta.is_file() {
            out.push((path, name));
        }
    }
    Ok(())
}

pub fn open_buffered(path: &Path) -> AppResult<std::io::BufReader<File>> {
    Ok(std::io::BufReader::with_capacity(256 * 1024, File::open(path)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        assert!(sanitize_entry_path("../evil.txt", 32).is_err());
        assert!(sanitize_entry_path("a/../../evil.txt", 32).is_err());
        assert!(sanitize_entry_path("a\\..\\..\\evil.txt", 32).is_err());
        assert!(sanitize_entry_path("/etc/passwd", 32).is_err());
        assert!(sanitize_entry_path("C:/Windows/evil.txt", 32).is_err());
        assert!(sanitize_entry_path("\\\\server\\share\\x", 32).is_err());
    }

    #[test]
    fn rejects_windows_edge_names() {
        assert!(sanitize_entry_path("CON.txt", 32).is_err());
        assert!(sanitize_entry_path("dir/COM1", 32).is_err());
        assert!(sanitize_entry_path("file.txt:stream", 32).is_err());
        assert!(sanitize_entry_path("trailing-dot./x", 32).is_err());
        assert!(sanitize_entry_path("a/b/c/d", 3).is_err());
    }

    #[test]
    fn accepts_normal_paths() {
        assert_eq!(sanitize_entry_path("folder/sub/file.txt", 32).unwrap(), PathBuf::from("folder").join("sub").join("file.txt"));
        assert_eq!(sanitize_entry_path("a\\b\\c.txt", 32).unwrap(), PathBuf::from("a").join("b").join("c.txt"));
    }
}
