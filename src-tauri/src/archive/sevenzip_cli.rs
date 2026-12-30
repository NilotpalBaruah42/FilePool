//! 7-Zip command line backend. Used for RAR extraction and archive checks.
//!
//! The external tool unpacks into a private staging folder inside the destination.
//! Every file is then imported into the destination through `ExtractGuard`, which applies
//! the same path safety rules, limits, overwrite policy and byte accounting as the native
//! extractors. Nothing is reported as extracted unless it really landed in the destination.

use super::{ArchiveEntryInfo, ArchiveInfo, ExtractGuard};
use crate::deps::{self, SevenZipTool};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::CancelToken;
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// Never keep a password in an error message.
fn redact(msg: &str, password: Option<&str>) -> String {
    match password {
        Some(pw) if !pw.is_empty() => msg.replace(pw, "***"),
        _ => msg.to_string(),
    }
}

struct RunResult {
    code: i32,
    output: String,
}

fn run_7z(tool: &SevenZipTool, args: &[String], cancel: &CancelToken) -> AppResult<RunResult> {
    let mut cmd = Command::new(&tool.exe);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    deps::hide_window(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Cannot start 7-Zip ({}): {e}. Install 7-Zip or clear the 7-Zip path in Settings.", tool.exe.display())))?;
    let out_pipe = child.stdout.take();
    let err_pipe = child.stderr.take();
    let t_out = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = out_pipe {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let t_err = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = err_pipe {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let status = loop {
        if cancel.is_cancelled() {
            deps::kill_process_tree(&mut child);
            let _ = t_out.join();
            let _ = t_err.join();
            return Err(AppError::Cancelled);
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(Duration::from_millis(60)),
            Err(e) => {
                deps::kill_process_tree(&mut child);
                return Err(AppError::msg(format!("7-Zip wait failed: {e}")));
            }
        }
    };
    let out = String::from_utf8_lossy(&t_out.join().unwrap_or_default()).to_string();
    let err = String::from_utf8_lossy(&t_err.join().unwrap_or_default()).to_string();
    Ok(RunResult {
        code: status.code().unwrap_or(-1),
        output: format!("{}\n{}", out.trim(), err.trim()),
    })
}

fn clean_name(raw: &str) -> String {
    raw.trim().trim_matches('"').replace('\\', "/")
}

/// 7z exit codes: 0 ok, 1 warning, 2 fatal, 7 command line, 8 memory, 255 stopped.
fn map_exit(res: &RunResult, password: Option<&str>, encrypted_hint: bool) -> AppError {
    let text = redact(res.output.trim(), password);
    let lower = text.to_lowercase();
    let short: String = text.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim().chars().take(300).collect();
    if lower.contains("wrong password") || lower.contains("can not open encrypted archive") || encrypted_hint && lower.contains("password") {
        if password.is_some() {
            AppError::msg("7-Zip could not open this archive: the password is wrong or the archive headers are damaged.")
        } else {
            AppError::msg("This archive is encrypted. Enter the password and try again.")
        }
    } else if lower.contains("can not open the file as archive") || lower.contains("is not archive") || lower.contains("unexpected end") || lower.contains("headers error") || lower.contains("data error") || lower.contains("crc failed") {
        AppError::msg(format!("The archive is corrupted, incomplete or not a real archive. 7-Zip says: {short}"))
    } else if lower.contains("unsupported method") {
        AppError::msg(format!("This archive uses a compression method that 7-Zip does not support: {short}"))
    } else {
        AppError::msg(format!("7-Zip failed with exit code {}: {}", res.code, short))
    }
}

/// Always passes a password switch so 7-Zip never waits for interactive input.
/// Without a real password a dummy value is used: unencrypted archives ignore it and
/// encrypted archives fail fast with "Wrong password", which becomes a clear message.
fn pw_arg(password: Option<&str>) -> String {
    match password.filter(|p| !p.is_empty()) {
        Some(p) => format!("-p{p}"),
        None => "-p-".to_string(),
    }
}

fn parse_slt(text: &str) -> Vec<BTreeMap<String, String>> {
    let mut entries: Vec<BTreeMap<String, String>> = Vec::new();
    let mut started = false;
    let mut current: Option<BTreeMap<String, String>> = None;
    for line in text.lines() {
        let line = line.trim_end_matches('\r');
        if !started {
            if line.trim() == "----------" {
                started = true;
            }
            continue;
        }
        if line.trim().is_empty() {
            if let Some(cur) = current.take() {
                if cur.contains_key("Path") {
                    entries.push(cur);
                }
            }
            continue;
        }
        if let Some((k, v)) = line.split_once(" = ") {
            let cur = current.get_or_insert_with(BTreeMap::new);
            cur.insert(k.trim().to_string(), v.to_string());
        }
    }
    if let Some(cur) = current {
        if cur.contains_key("Path") {
            entries.push(cur);
        }
    }
    entries
}

fn list_entries(tool: &SevenZipTool, path: &Path, password: Option<&str>, cancel: &CancelToken) -> AppResult<Vec<ArchiveEntryInfo>> {
    let mut args: Vec<String> = vec!["l".into(), "-slt".into(), "-y".into(), "-bd".into(), pw_arg(password)];
    args.push("--".into());
    args.push(path.to_string_lossy().to_string());
    let res = run_7z(tool, &args, cancel)?;
    if res.code != 0 {
        return Err(map_exit(&res, password, true));
    }
    let raw = parse_slt(&res.output);
    if raw.is_empty() && !res.output.contains("Path = ") {
        // An archive with zero entries is valid; distinguish it from unparsable output.
        let lower = res.output.to_lowercase();
        if lower.contains("errors") || lower.contains("error:") {
            return Err(map_exit(&res, password, true));
        }
    }
    let mut entries = Vec::new();
    for m in raw {
        let name = clean_name(m.get("Path").map(|s| s.as_str()).unwrap_or(""));
        if name.is_empty() || name == "." {
            continue;
        }
        let is_dir = m.get("Folder").map(|v| v.trim() == "+").unwrap_or(false)
            || m.get("Attributes").map(|a| a.trim_start().starts_with('D')).unwrap_or(false);
        let size = m.get("Size").and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
        let compressed = m.get("Packed Size").and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
        let encrypted = m.get("Encrypted").map(|v| v.trim() == "+").unwrap_or(false);
        entries.push(ArchiveEntryInfo {
            name,
            size: if is_dir { 0 } else { size },
            compressed_size: if is_dir { 0 } else { compressed },
            is_dir,
            encrypted,
        });
        if super::list_is_full(entries.len()) {
            break;
        }
    }
    Ok(entries)
}

#[allow(dead_code)]
pub fn list(tool: &SevenZipTool, path: &Path, password: Option<&str>, cancel: &CancelToken) -> AppResult<ArchiveInfo> {
    let entries = list_entries(tool, path, password, cancel)?;
    let mut total_size = 0u64;
    let mut encrypted = false;
    for e in &entries {
        total_size = total_size.saturating_add(e.size);
        encrypted |= e.encrypted;
    }
    Ok(ArchiveInfo {
        path: path.to_string_lossy().to_string(),
        format: super::detect_format(path).unwrap_or_else(|| "rar".into()),
        entry_count: entries.len(),
        entries,
        total_size,
        total_compressed: 0,
        encrypted,
        truncated: false,
    })
}

struct Staging(PathBuf);

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn unique_staging(dest: &Path) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = dest.join(format!(".filepool_staging_{}_{}", std::process::id(), stamp));
    dir
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let p = entry.path();
        let meta = fs::symlink_metadata(&p)?;
        if meta.file_type().is_symlink() {
            // Never follow or import links from an archive.
            continue;
        }
        if meta.is_dir() {
            collect_files(root, &p, out)?;
        } else if meta.is_file() {
            let rel = p.strip_prefix(root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default();
            out.push((rel, p));
        }
    }
    Ok(())
}

/// Extracts an archive with 7-Zip into a staging folder and imports every file through the guard.
pub fn extract(
    tool: &SevenZipTool,
    path: &Path,
    guard: &mut ExtractGuard,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let entries = list_entries(tool, path, password, cancel)?;
    let expected_files = entries.iter().filter(|e| !e.is_dir).count();
    let total_size: u64 = entries.iter().map(|e| e.size).sum();
    guard.precheck(entries.len(), total_size)?;

    let staging_path = unique_staging(guard.root());
    fs::create_dir_all(&staging_path)?;
    let staging = Staging(staging_path.clone());

    let mut args: Vec<String> = vec!["x".into(), "-y".into(), "-bd".into(), "-aoa".into(), pw_arg(password)];
    args.push(format!("-o{}", staging_path.to_string_lossy()));
    args.push("--".into());
    args.push(path.to_string_lossy().to_string());
    let res = run_7z(tool, &args, cancel)?;
    if res.code != 0 {
        return Err(map_exit(&res, password, true));
    }

    // Import regular files through the safety guard.
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    collect_files(&staging_path, &staging_path, &mut files)?;
    files.sort_by(|a, b| a.0.cmp(&b.0));
    if expected_files > 0 && files.is_empty() {
        return Err(AppError::msg(
            "7-Zip finished without errors, but no files were extracted. The archive may be empty, encrypted or damaged.",
        ));
    }
    // Create declared folders first (keeps empty folders).
    for e in entries.iter().filter(|e| e.is_dir) {
        guard.dir(&e.name)?;
    }
    let mut imported = 0usize;
    for (rel, staged) in &files {
        cancel.check()?;
        let imported_ok = guard.import_file(rel, staged, cancel)?;
        if imported_ok {
            imported += 1;
        }
        progress(Progress::message(format!("Extracted {rel}")));
    }
    if imported + guard.skipped_list().len() < expected_files && expected_files > 0 {
        return Err(AppError::msg(format!(
            "Only {imported} of {expected_files} files were extracted. The archive may be damaged or incomplete. Nothing was reported as fully successful.",
        )));
    }
    drop(staging);
    progress(Progress::fraction(1.0));
    Ok(())
}

/// Tests an archive with 7-Zip (`t` command). Returns Ok only when every entry passes the CRC test.
pub fn test(tool: &SevenZipTool, path: &Path, password: Option<&str>, cancel: &CancelToken, progress: &mut dyn FnMut(Progress)) -> AppResult<()> {
    let entries = list_entries(tool, path, password, cancel)?;
    let expected = entries.iter().filter(|e| !e.is_dir).count();
    let mut args: Vec<String> = vec!["t".into(), "-bd".into(), pw_arg(password)];
    args.push("--".into());
    args.push(path.to_string_lossy().to_string());
    progress(Progress::message("Testing archive with 7-Zip".to_string()));
    let res = run_7z(tool, &args, cancel)?;
    if res.code != 0 {
        return Err(map_exit(&res, password, true));
    }
    let lower = res.output.to_lowercase();
    if lower.contains("can not open") || lower.contains("data error") || lower.contains("crc failed") {
        return Err(map_exit(&res, password, true));
    }
    // 7-Zip prints "Everything is Ok" and the number of files. Check the count when it is shown.
    if let Some(pos) = lower.find("files") {
        let before = &res.output[..pos];
        let count: String = before
            .chars()
            .rev()
            .take_while(|c| c.is_ascii_digit() || *c == ' ')
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        if let Ok(n) = count.trim().parse::<usize>() {
            if n < expected {
                return Err(AppError::msg(format!(
                    "7-Zip tested only {n} of {expected} files. The archive is incomplete or damaged."
                )));
            }
        }
    }
    if !lower.contains("everything is ok") {
        return Err(AppError::msg("7-Zip did not confirm that the archive is valid. It may be damaged."));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

