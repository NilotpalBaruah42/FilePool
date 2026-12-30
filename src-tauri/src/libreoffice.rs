//! LibreOffice adapter: headless conversion with an isolated user profile, captured output,
//! cancellation, timeout and output verification. LibreOffice itself is located by `deps`.

use crate::deps::{self, LibreOfficeTool};
use crate::error::{AppError, AppResult};
use crate::util::{ensure_parent, CancelToken};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Timeout for one document conversion.
const CONVERT_TIMEOUT: Duration = Duration::from_secs(300);

fn lo_filter(target: &str) -> String {
    match target {
        "pdf" => "pdf:writer_pdf_Export".into(),
        "docx" => "docx:MS Word 2007 XML".into(),
        "doc" => "doc:MS Word 97".into(),
        "odt" => "odt:writer8".into(),
        "txt" => "txt:Text".into(),
        "html" => "html:HTML (StarWriter)".into(),
        "rtf" => "rtf:Rich Text Format".into(),
        "xlsx" => "xlsx:Calc MS Excel 2007 XML".into(),
        "xls" => "xls:MS Excel 97".into(),
        "ods" => "ods:calc8".into(),
        "csv" => "csv:Text - txt - csv (StarCalc)".into(),
        "pptx" => "pptx:Impress MS PowerPoint 2007 XML".into(),
        "ppt" => "ppt:MS PowerPoint 97".into(),
        "odp" => "odp:impress8".into(),
        "epub" => "epub:EPUB".into(),
        other => other.to_string(),
    }
}

/// The Writer/Calc/Impress filter family depends on the input document. PDF export uses a
/// different filter name for each family: try the family that matches the input.
fn doc_family(from: &str) -> &'static str {
    if from == "pdf" {
        "draw"
    } else if matches!(from, "xls" | "xlsx" | "ods" | "csv") {
        "calc"
    } else if matches!(from, "ppt" | "pptx" | "odp") {
        "impress"
    } else {
        "writer"
    }
}

fn filters_for(from: &str, target: &str) -> Vec<String> {
    if target == "html" && doc_family(from) != "writer" {
        // Draw (PDF) and Impress (slides) have their own HTML export; the plain "html" filter selects it.
        return vec!["html".into()];
    }
    if target != "pdf" {
        return vec![lo_filter(target)];
    }
    let sheet = matches!(from, "xls" | "xlsx" | "ods" | "csv");
    let slide = matches!(from, "ppt" | "pptx" | "odp");
    if sheet {
        vec!["pdf:calc_pdf_Export".into()]
    } else if slide {
        vec!["pdf:impress_pdf_Export".into()]
    } else {
        vec!["pdf:writer_pdf_Export".into(), "pdf".into()]
    }
}

/// Builds a file:// URL for a Windows/POSIX folder path that is safe inside -env:UserInstallation.
fn file_url(path: &Path) -> String {
    let s = path.to_string_lossy().replace('\\', "/");
    let mut out = String::from("file:///");
    for ch in s.chars() {
        match ch {
            ' ' => out.push_str("%20"),
            '%' => out.push_str("%25"),
            '#' => out.push_str("%23"),
            '?' => out.push_str("%3F"),
            '"' => out.push_str("%22"),
            _ => out.push(ch),
        }
    }
    out
}

fn base_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

fn find_produced(outdir: &Path, input: &Path, target: &str) -> Option<PathBuf> {
    let want = format!(
        "{}.{}",
        input.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
        target
    )
    .to_lowercase();
    let entries: Vec<PathBuf> = fs::read_dir(outdir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
    if let Some(p) = entries.iter().find(|p| base_name(p).to_lowercase() == want) {
        return Some(p.clone());
    }
    // Some filters change the extension (for example html). Accept one single output file.
    if entries.len() == 1 {
        return Some(entries[0].clone());
    }
    None
}

/// Checks that a converted document looks like a real file of the target type.
pub fn verify_document(output: &Path, target: &str) -> AppResult<()> {
    let meta = fs::metadata(output).map_err(|_| AppError::msg("LibreOffice reported success, but the output file does not exist."))?;
    if meta.len() == 0 {
        return Err(AppError::msg("LibreOffice reported success, but the output file is empty (0 bytes)."));
    }
    let mut head = [0u8; 8];
    let n = {
        use std::io::Read as _;
        fs::File::open(output)?.read(&mut head).unwrap_or(0)
    };
    let head = &head[..n];
    let lower_target = target.to_lowercase();
    match lower_target.as_str() {
        "pdf" => {
            if !head.starts_with(b"%PDF-") {
                return Err(AppError::msg("LibreOffice wrote a file, but it is not a valid PDF (missing %PDF header)."));
            }
        }
        "docx" | "xlsx" | "pptx" | "odt" | "ods" | "odp" | "epub" => {
            if !(head.starts_with(b"PK")) {
                return Err(AppError::msg(format!(
                    "LibreOffice wrote a file, but it is not a valid .{lower_target} document (the archive header is missing)."
                )));
            }
        }
        "rtf" => {
            if !head.starts_with(b"{\\rtf") {
                return Err(AppError::msg("LibreOffice wrote a file, but it is not valid RTF."));
            }
        }
        "html" | "htm" => {
            let text = fs::read_to_string(output).unwrap_or_default().to_lowercase();
            if !(text.contains("<html") || text.contains("<table") || text.contains("<body") || text.contains("<!doctype")) {
                return Err(AppError::msg("LibreOffice wrote a file, but it does not look like HTML."));
            }
        }
        _ => {}
    }
    Ok(())
}

/// Rejects damaged inputs before LibreOffice runs. LibreOffice is very tolerant: it would
/// otherwise turn a broken DOCX that is really plain text into a PDF, which looks like a
/// success for a file that is not a document at all.
fn validate_input(input: &Path, from: &str) -> AppResult<()> {
    let required: Option<&str> = match from {
        "docx" => Some("word/document.xml"),
        "xlsx" => Some("xl/workbook.xml"),
        "pptx" => Some("ppt/presentation.xml"),
        "odt" | "ods" | "odp" => Some("content.xml"),
        "epub" => Some("META-INF/container.xml"),
        _ => None,
    };
    let mut head = [0u8; 8];
    let n = fs::File::open(input)?.read(&mut head).unwrap_or(0);
    let head = &head[..n];
    if let Some(member) = required {
        let is_zip = zip::ZipArchive::new(fs::File::open(input)?).ok().map(|mut z| z.by_name(member).is_ok()).unwrap_or(false);
        if !is_zip {
            return Err(AppError::msg(format!(
                "The file is not a valid .{from} document: it is damaged, incomplete or has the wrong extension."
            )));
        }
    } else if matches!(from, "doc" | "xls" | "ppt") {
        if !head.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
            return Err(AppError::msg(format!(
                "The file is not a valid .{from} document: it is damaged or has the wrong extension."
            )));
        }
    } else if from == "pdf" && !head.starts_with(b"%PDF-") {
        return Err(AppError::msg("The file is not a valid PDF: it is damaged or has the wrong extension."));
    }
    Ok(())
}

/// Converts a document with LibreOffice in headless mode and a temporary user profile.
pub fn convert(
    tool: &LibreOfficeTool,
    input: &Path,
    output: &Path,
    target: &str,
    temp_root: &Path,
    cancel: &CancelToken,
) -> AppResult<()> {
    if !tool.runner.is_file() {
        return Err(AppError::msg(format!(
            "LibreOffice was not found at {}. {}",
            tool.runner.display(),
            deps::libreoffice_missing_message()
        )));
    }
    if !input.is_file() {
        return Err(AppError::msg(format!("The input file does not exist: {}", input.display())));
    }
    if fs::metadata(input).map(|m| m.len() == 0).unwrap_or(false) {
        return Err(AppError::msg(format!("The input file is empty (0 bytes): {}", input.display())));
    }
    ensure_parent(output)?;
    let from = crate::types::ext_of(input);
    validate_input(input, &from)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let work = temp_root.join(format!("lo_{}_{}", std::process::id(), stamp));
    let profile = work.join("profile");
    let outdir = work.join("out");
    fs::create_dir_all(&profile)?;
    fs::create_dir_all(&outdir)?;
    let cleanup = |work: &Path| {
        let _ = fs::remove_dir_all(work);
    };

    let profile_url = file_url(&profile);
    let filters = filters_for(&from, &target.to_lowercase());
    let mut last_error: Option<String> = None;
    let mut produced: Option<PathBuf> = None;

    for filter in filters {
        cancel.check()?;
        // A fresh output folder per attempt.
        let _ = fs::remove_dir_all(&outdir);
        fs::create_dir_all(&outdir)?;
        let mut cmd = Command::new(&tool.runner);
        cmd.arg("--headless")
            .arg("--invisible")
            .arg("--nologo")
            .arg("--nodefault")
            .arg("--norestore")
            .arg("--nolockcheck")
            .arg("--nofirststartwizard")
            .arg(format!("-env:UserInstallation={profile_url}"))
            .arg("--convert-to")
            .arg(&filter)
            .arg("--outdir")
            .arg(&outdir)
            .arg(input)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        deps::hide_window(&mut cmd);
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                cleanup(&work);
                return Err(AppError::msg(format!("Cannot start LibreOffice ({}): {e}", tool.runner.display())));
            }
        };
        let out_pipe = child.stdout.take();
        let err_pipe = child.stderr.take();
        let t_out = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut s) = out_pipe {
                let _ = s.read_to_end(&mut buf);
            }
            String::from_utf8_lossy(&buf).to_string()
        });
        let t_err = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut s) = err_pipe {
                let _ = s.read_to_end(&mut buf);
            }
            String::from_utf8_lossy(&buf).to_string()
        });
        let start = Instant::now();
        let status = loop {
            if cancel.is_cancelled() {
                deps::kill_process_tree(&mut child);
                let _ = t_out.join();
                let _ = t_err.join();
                cleanup(&work);
                return Err(AppError::Cancelled);
            }
            match child.try_wait() {
                Ok(Some(st)) => break Some(st),
                Ok(None) => {
                    if start.elapsed() > CONVERT_TIMEOUT {
                        deps::kill_process_tree(&mut child);
                        break None;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(e) => {
                    deps::kill_process_tree(&mut child);
                    let _ = t_out.join();
                    let _ = t_err.join();
                    cleanup(&work);
                    return Err(AppError::msg(format!("LibreOffice wait failed: {e}")));
                }
            }
        };
        let out_text = t_out.join().unwrap_or_default();
        let err_text = t_err.join().unwrap_or_default();
        if status.is_none() {
            cleanup(&work);
            return Err(AppError::msg(format!(
                "LibreOffice did not finish in {} seconds. The document may be very large or LibreOffice may be stuck.",
                CONVERT_TIMEOUT.as_secs()
            )));
        }
        let ok = status.map(|s| s.success()).unwrap_or(false);
        let combined = format!("{} {}", out_text.trim(), err_text.trim());
        let combined_short: String = combined.trim().chars().take(400).collect();
        match find_produced(&outdir, input, &target.to_lowercase()) {
            Some(p) if ok || p.is_file() => {
                produced = Some(p);
                break;
            }
            _ => {
                last_error = Some(if combined_short.is_empty() {
                    format!("LibreOffice exited with code {:?} and wrote no output.", status.and_then(|s| s.code()))
                } else {
                    format!("LibreOffice says: {combined_short}")
                });
            }
        }
    }

    let produced = match produced {
        Some(p) => p,
        None => {
            cleanup(&work);
            return Err(AppError::msg(format!(
                "LibreOffice did not convert this .{from} document to .{target}. {}. The document may be damaged, password protected or not a real .{from} file.",
                last_error.unwrap_or_else(|| "No output was written".into())
            )));
        }
    };
    let copy_result = fs::copy(&produced, output).map(|_| ()).map_err(|e| AppError::msg(format!("Cannot save the converted file: {e}")));
    cleanup(&work);
    copy_result?;
    cancel.check()?;
    verify_document(output, &target.to_lowercase())
}
