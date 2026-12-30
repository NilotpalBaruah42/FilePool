//! ZIP support: list, extract, test and create (deflate/store, AES-256 encryption).

use super::{pump, ArchiveEntryInfo, ArchiveInfo, ExtractGuard, CREATE_FORMATS};
use crate::error::{AppError, AppResult};
use crate::types::Progress;
use crate::util::{collect_archive_inputs, ensure_parent, open_buffered, CancelToken};
use std::fs::File;
use std::io::{BufWriter, Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{AesMode, CompressionMethod, ZipArchive, ZipWriter};

fn open_zip(path: &Path) -> AppResult<ZipArchive<File>> {
    let file = File::open(path)?;
    ZipArchive::new(file).map_err(|e| AppError::msg(format!("Cannot open ZIP archive: {e}")))
}

pub fn list(path: &Path) -> AppResult<ArchiveInfo> {
    let mut archive = open_zip(path)?;
    let len = archive.len();
    let mut entries = Vec::new();
    let mut total_size = 0u64;
    let mut total_compressed = 0u64;
    let mut encrypted = false;
    let mut truncated = false;
    for i in 0..len {
        if super::list_is_full(entries.len()) {
            truncated = true;
            break;
        }
        let raw = archive.by_index_raw(i)?;
        let e = ArchiveEntryInfo {
            name: raw.name().replace('\\', "/"),
            size: raw.size(),
            compressed_size: raw.compressed_size(),
            is_dir: raw.is_dir(),
            encrypted: raw.encrypted(),
        };
        encrypted |= e.encrypted;
        total_size = total_size.saturating_add(e.size);
        total_compressed = total_compressed.saturating_add(e.compressed_size);
        entries.push(e);
    }
    Ok(ArchiveInfo {
        path: path.to_string_lossy().to_string(),
        format: "zip".into(),
        entry_count: len,
        entries,
        total_size,
        total_compressed,
        encrypted,
        truncated,
    })
}

struct RawMeta {
    name: String,
    size: u64,
    compressed: u64,
    encrypted: bool,
    is_dir: bool,
    is_symlink: bool,
}

fn raw_meta(archive: &mut ZipArchive<File>, i: usize) -> AppResult<RawMeta> {
    let raw = archive.by_index_raw(i)?;
    Ok(RawMeta {
        name: raw.name().replace('\\', "/"),
        size: raw.size(),
        compressed: raw.compressed_size(),
        encrypted: raw.encrypted(),
        is_dir: raw.is_dir(),
        is_symlink: raw.is_symlink(),
    })
}

pub fn extract(
    path: &Path,
    guard: &mut ExtractGuard,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let mut archive = open_zip(path)?;
    let len = archive.len();
    // Precheck on the declared sizes.
    let mut count = 0usize;
    let mut total = 0u64;
    for i in 0..len {
        if let Ok(m) = raw_meta(&mut archive, i) {
            count += 1;
            total = total.saturating_add(m.size);
        }
    }
    guard.precheck(count, total)?;

    for i in 0..len {
        cancel.check()?;
        let meta = raw_meta(&mut archive, i)?;
        if meta.is_symlink {
            guard.note_skip(&meta.name, "symbolic link entries are not extracted");
            continue;
        }
        if meta.is_dir {
            guard.dir(&meta.name)?;
            continue;
        }
        let target = match guard.file(&meta.name)? {
            Some(t) => t,
            None => continue,
        };
        let mut zf = if meta.encrypted {
            let pw = password.ok_or_else(|| {
                AppError::msg(format!("{} is encrypted. Enter the password and try again.", meta.name))
            })?;
            archive
                .by_index_decrypt(i, pw.as_bytes())
                .map_err(|e| match e {
                    zip::result::ZipError::InvalidPassword => AppError::msg("Incorrect password for this ZIP archive"),
                    other => AppError::from(other),
                })?
        } else {
            archive.by_index(i)?
        };
        let mut out = BufWriter::new(File::create(&target)?);
        let name_for_cb = meta.name.clone();
        let mut last_report = 0u64;
        pump(
            &mut zf,
            &mut out,
            cancel,
            guard,
            &mut |done| {
                if done - last_report >= 4 * 1024 * 1024 {
                    last_report = done;
                    progress(Progress::message(format!("Extracting {name_for_cb}")));
                }
            },
        )
        .map_err(|e| match e {
            AppError::Message(m) if meta.encrypted && (m.contains("Checksum") || m.contains("crc") || m.contains("Invalid")) => {
                AppError::msg(reason_or_password(&m, meta.encrypted, &meta.name))
            }
            other => other,
        })?;
        out.flush()?;
        progress(Progress::message(format!("Extracted {}", meta.name)));
    }
    progress(Progress::fraction(1.0));
    Ok(())
}

fn reason_or_password(m: &str, encrypted: bool, name: &str) -> String {
    if encrypted {
        format!("Cannot extract {name}. The password is wrong or the data is corrupted ({m}).")
    } else {
        format!("Data error in {name}: {m}")
    }
}

pub fn test(
    path: &Path,
    password: Option<&str>,
    cancel: &CancelToken,
    progress: &mut dyn FnMut(Progress),
) -> AppResult<()> {
    let mut archive = open_zip(path)?;
    let len = archive.len();
    let mut sink = [0u8; 0];
    let mut buf = vec![0u8; 256 * 1024];
    for i in 0..len {
        cancel.check()?;
        if i % 25 == 0 {
            progress(Progress::fraction(i as f32 / len.max(1) as f32));
        }
        let meta = raw_meta(&mut archive, i)?;
        if meta.is_dir || meta.is_symlink {
            continue;
        }
        let mut zf = if meta.encrypted {
            let pw = password.ok_or_else(|| {
                AppError::msg(format!("{} is encrypted. Enter the password to test this archive.", meta.name))
            })?;
            archive.by_index_decrypt(i, pw.as_bytes()).map_err(|e| match e {
                zip::result::ZipError::InvalidPassword => AppError::msg("Incorrect password for this ZIP archive"),
                other => AppError::from(other),
            })?
        } else {
            archive.by_index(i)?
        };
        loop {
            cancel.check()?;
            let n = zf.read(&mut buf)?;
            if n == 0 {
                break;
            }
            let _ = &mut sink;
            std::hint::black_box(&buf[..n]);
        }
        progress(Progress::message(format!("Checked {}", meta.name)));
    }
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
    let total_bytes: u64 = items
        .iter()
        .filter(|(p, _)| p.is_file())
        .filter_map(|(p, _)| std::fs::metadata(p).ok().map(|m| m.len()))
        .sum::<u64>()
        .max(1);
    let mut written = 0u64;

    let file = File::create(output)?;
    let mut writer = ZipWriter::new(BufWriter::new(file));
    let method = if level == 0 { CompressionMethod::Stored } else { CompressionMethod::Deflated };
    for (i, (src, name)) in items.iter().enumerate() {
        cancel.check()?;
        let clean_name = name.replace('\\', "/");
        if src.is_dir() {
            let opts = SimpleFileOptions::default();
            writer.add_directory(format!("{}/", clean_name.trim_end_matches('/')), opts)?;
            progress(Progress::message(format!("Adding {clean_name}/")));
            continue;
        }
        let opts = SimpleFileOptions::default()
            .compression_method(method)
            .compression_level(if level == 0 { None } else { Some(level) })
            .large_file(true);
        let (entry_name, opts_enc) = match password {
            Some(pw) => (clean_name.clone(), opts.with_aes_encryption(AesMode::Aes256, pw)),
            None => (clean_name.clone(), opts),
        };
        writer.start_file(entry_name, opts_enc)?;
        let mut reader = open_buffered(src)?;
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            cancel.check()?;
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n])?;
            written += n as u64;
            if written % (2 * 1024 * 1024) < n as u64 {
                progress(Progress::fraction(written as f32 / total_bytes as f32));
            }
        }
        progress(Progress::message(format!("Added {clean_name}")));
        let _ = i;
    }
    writer.finish()?;
    progress(Progress::fraction(1.0));
    let _ = CREATE_FORMATS;
    Ok(())
}
