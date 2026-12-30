//! Document engine. Text, HTML, RTF, CSV, XLSX and PDF work natively (no external tools).
//! Office formats such as DOCX, PPTX, ODT and EPUB need LibreOffice, which is optional.

use crate::error::{AppError, AppResult};
use crate::types::{ext_of, DOC_EXTS, EBOOK_EXTS, SHEET_EXTS, SLIDE_EXTS};
use crate::util::{ensure_parent, read_text, CancelToken};
use lopdf::{dictionary, Document, Object, Stream};
use std::fs;
use std::path::{Path, PathBuf};

pub const TEXT_DOC_EXTS: &[&str] = &["txt", "md", "html", "htm", "rtf"];
pub const NATIVE_DOC_TARGETS: &[&str] = &["txt", "html", "pdf", "rtf"];
pub const SHEET_READ_EXTS: &[&str] = &["csv", "xlsx", "xls", "ods"];
pub const SHEET_TARGETS: &[&str] = &["csv", "xlsx", "html", "txt"];
pub const PDF_TARGETS: &[&str] = &["txt"];

// ---------------------------------------------------------------------------
// Plain text helpers
// ---------------------------------------------------------------------------

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '&' {
            out.push(c);
            continue;
        }
        let mut entity = String::new();
        let mut closed = false;
        while let Some(&n) = chars.peek() {
            if n == ';' {
                chars.next();
                closed = true;
                break;
            }
            if entity.len() > 10 || n == '&' || n == '<' || n.is_whitespace() {
                break;
            }
            entity.push(n);
            chars.next();
        }
        if !closed {
            out.push('&');
            out.push_str(&entity);
            continue;
        }
        let lower = entity.to_lowercase();
        match lower.as_str() {
            "amp" => out.push('&'),
            "lt" => out.push('<'),
            "gt" => out.push('>'),
            "quot" => out.push('"'),
            "apos" => out.push('\''),
            "nbsp" => out.push(' '),
            other => {
                if let Some(num) = other.strip_prefix("#x").and_then(|h| u32::from_str_radix(h, 16).ok()) {
                    if let Some(ch) = char::from_u32(num) {
                        out.push(ch);
                    }
                } else if let Some(num) = other.strip_prefix('#').and_then(|d| d.parse::<u32>().ok()) {
                    if let Some(ch) = char::from_u32(num) {
                        out.push(ch);
                    }
                } else {
                    out.push('&');
                    out.push_str(&entity);
                    out.push(';');
                }
            }
        }
    }
    out
}

/// Converts HTML to plain text without external libraries. Scripts and styles are removed.
pub fn html_to_text(html: &str) -> String {
    let lower = html.to_lowercase();
    let bytes = html.as_bytes();
    let mut out = String::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let rest = &html[i..];
        if rest.starts_with('<') {
            if lower[i..].starts_with("<!--") {
                if let Some(end) = html[i + 4..].find("-->") {
                    i = i + 4 + end + 3;
                    continue;
                }
                break;
            }
            // Raw text elements: skip their whole content.
            let mut skipped = false;
            for tag in ["script", "style", "head"] {
                if lower[i..].starts_with(&format!("<{tag}")) {
                    if let Some(end_rel) = lower[i..].find(&format!("</{tag}")) {
                        if let Some(close) = html[i + end_rel..].find('>') {
                            i = i + end_rel + close + 1;
                            skipped = true;
                            break;
                        }
                    }
                }
            }
            if skipped {
                continue;
            }
            let tag_end = html[i..].find('>').map(|p| i + p).unwrap_or(bytes.len());
            let tag = lower[i + 1..tag_end].trim_start();
            if tag.starts_with("br") || tag.starts_with("/p") || tag.starts_with("/div") || tag.starts_with("/h") || tag.starts_with("/li") || tag.starts_with("/tr") {
                out.push('\n');
            } else if tag.starts_with("li") || tag.starts_with("td") || tag.starts_with("th") {
                out.push(' ');
            }
            i = (tag_end + 1).min(bytes.len());
            continue;
        }
        // Copy a run of text up to the next tag.
        let next = html[i..].find('<').map(|p| i + p).unwrap_or(bytes.len());
        out.push_str(&decode_entities(&html[i..next]));
        i = next;
    }
    // Collapse excessive blank lines.
    let mut lines: Vec<String> = Vec::new();
    let mut blank = 0;
    for line in out.replace('\r', "").lines() {
        let trimmed = line.trim_end();
        if trimmed.trim().is_empty() {
            blank += 1;
            if blank <= 1 {
                lines.push(String::new());
            }
        } else {
            blank = 0;
            lines.push(trimmed.to_string());
        }
    }
    lines.join("\n").trim().to_string()
}

/// Very small RTF to text reader: handles \par, \line, \tab, \'hh and ignores control words.
pub fn rtf_to_text(rtf: &str) -> String {
    let bytes = rtf.as_bytes();
    let mut out = String::new();
    let mut i = 0usize;
    let mut depth = 0usize;
    let mut skip_depth: Option<usize> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'{' {
            depth += 1;
            i += 1;
            continue;
        }
        if b == b'}' {
            if let Some(sd) = skip_depth {
                if depth <= sd {
                    skip_depth = None;
                }
            }
            depth = depth.saturating_sub(1);
            i += 1;
            continue;
        }
        if b == b'\\' {
            // Control word or escape.
            if i + 1 >= bytes.len() {
                break;
            }
            let next = bytes[i + 1];
            if next == b'\'' && i + 3 < bytes.len() {
                if let Ok(v) = u8::from_str_radix(&rtf[i + 2..i + 4], 16) {
                    if skip_depth.is_none() {
                        out.push(v as char);
                    }
                }
                i += 4;
                continue;
            }
            if next == b'\\' || next == b'{' || next == b'}' {
                if skip_depth.is_none() {
                    out.push(next as char);
                }
                i += 2;
                continue;
            }
            if next == b'*' {
                // Ignorable destination: skip until the group ends.
                if skip_depth.is_none() {
                    skip_depth = Some(depth);
                }
                i += 2;
                continue;
            }
            if next == b'~' {
                if skip_depth.is_none() {
                    out.push(' ');
                }
                i += 2;
                continue;
            }
            let mut j = i + 1;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            let word = &rtf[i + 1..j];
            let mut k = j;
            if k < bytes.len() && (bytes[k] == b'-' || bytes[k].is_ascii_digit()) {
                while k < bytes.len() && (bytes[k] == b'-' || bytes[k].is_ascii_digit()) {
                    k += 1;
                }
            }
            if k < bytes.len() && bytes[k] == b' ' {
                k += 1;
            }
            if skip_depth.is_none() {
                match word {
                    "par" | "line" => out.push('\n'),
                    "tab" => out.push('\t'),
                    "fonttbl" | "colortbl" | "stylesheet" | "info" | "pict" | "object" | "header" | "footer" | "fldinst" => {
                        skip_depth = Some(depth);
                    }
                    _ => {}
                }
            }
            i = k;
            continue;
        }
        if skip_depth.is_none() {
            if b == b'\r' || b == b'\n' {
                // Raw line breaks in RTF are not content.
            } else {
                // Copy one full UTF-8 character.
                let ch = rtf[i..].chars().next().unwrap_or(' ');
                out.push(ch);
                i += ch.len_utf8();
                continue;
            }
        }
        i += 1;
    }
    out.trim().to_string()
}

fn read_plain(input: &Path, ext: &str) -> AppResult<String> {
    let raw = read_text(input)?;
    Ok(match ext {
        "html" | "htm" => html_to_text(&raw),
        "rtf" => rtf_to_text(&raw),
        _ => raw,
    })
}

fn text_to_html_doc(text: &str, title: &str) -> String {
    format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>body{{font-family:Segoe UI,Arial,sans-serif;margin:2rem;line-height:1.5}}pre{{white-space:pre-wrap;font-family:inherit}}</style>\n</head>\n<body>\n<pre>{}</pre>\n</body>\n</html>\n",
        escape_html(title),
        escape_html(text)
    )
}

fn text_to_rtf(text: &str) -> String {
    let mut out = String::from("{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil\\fcharset0 Segoe UI;}}\\f0\\fs20 ");
    let mut count = 0usize;
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '{' => out.push_str("\\{"),
            '}' => out.push_str("\\}"),
            '\n' => out.push_str("\\par\n"),
            '\t' => out.push_str("\\tab "),
            c if (c as u32) < 128 => out.push(c),
            c if (c as u32) <= 0xFFFF => out.push_str(&format!("\\u{}?", c as i32)),
            _c => out.push('?'),
        }
        count += 1;
        if count % 2000 == 0 {
            out.push_str("\\par\n");
        }
    }
    out.push('}');
    out
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

fn pdf_escape(line: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(line.len() + 8);
    for ch in line.chars() {
        let code = ch as u32;
        if code > 0xFF {
            out.push(b'?');
            continue;
        }
        let b = code as u8;
        match b {
            b'(' | b')' | b'\\' => {
                out.push(b'\\');
                out.push(b);
            }
            b if b < 0x20 => out.push(b' '),
            other => out.push(other),
        }
    }
    out
}

/// Writes plain text into a simple PDF (Helvetica, A4-like 612x792 points).
/// Characters outside Latin-1 are written as '?'.
pub fn text_to_pdf(text: &str, output: &Path) -> AppResult<()> {
    ensure_parent(output)?;
    let max_chars = 95usize;
    let max_lines = 54usize;
    let mut lines: Vec<String> = Vec::new();
    for raw_line in text.replace('\r', "").split('\n') {
        if raw_line.is_empty() {
            lines.push(String::new());
            continue;
        }
        // Wrap by characters, preferring a space boundary.
        let mut current = String::new();
        let mut current_len = 0usize;
        for word in raw_line.split(' ') {
            let wlen = word.chars().count();
            if current_len > 0 && current_len + 1 + wlen > max_chars {
                lines.push(std::mem::take(&mut current));
                current_len = 0;
            }
            if wlen > max_chars {
                // Very long token: hard-split.
                for part in word.chars().collect::<Vec<_>>().chunks(max_chars) {
                    if current_len > 0 {
                        lines.push(std::mem::take(&mut current));
                        current_len = 0;
                    }
                    let s: String = part.iter().collect();
                    lines.push(s);
                }
                continue;
            }
            if current_len > 0 {
                current.push(' ');
                current_len += 1;
            }
            current.push_str(word);
            current_len += wlen;
        }
        lines.push(current);
    }
    if lines.is_empty() {
        lines.push(String::new());
    }

    let mut doc = Document::with_version("1.5");
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });
    let pages_id = doc.new_object_id();
    let mut kids: Vec<Object> = Vec::new();
    for chunk in lines.chunks(max_lines) {
        let mut content: Vec<u8> = Vec::new();
        content.extend_from_slice(b"BT\n/F1 10 Tf\n");
        content.extend_from_slice(b"54 738 Td\n");
        content.extend_from_slice(b"12.5 TL\n");
        for line in chunk {
            content.push(b'(');
            content.extend_from_slice(&pdf_escape(line));
            content.extend_from_slice(b") Tj\nT*\n");
        }
        content.extend_from_slice(b"ET\n");
        let mut stream = Stream::new(dictionary! {}, content);
        stream.compress().map_err(|e| AppError::msg(format!("PDF compression failed: {e}")))?;
        let content_id = doc.add_object(stream);
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Resources" => dictionary! { "Font" => dictionary! { "F1" => font_id } },
            "Contents" => content_id,
        });
        kids.push(page_id.into());
    }
    let count = kids.len() as i64;
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => count,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.compress();
    doc.save(output).map_err(|e| AppError::msg(format!("Cannot write PDF: {e}")))?;
    Ok(())
}

/// Extracts text from a PDF using lopdf. Protected by a decompressed-size limit.
pub fn pdf_to_text(input: &Path, output: &Path, cancel: &CancelToken) -> AppResult<()> {
    cancel.check()?;
    ensure_parent(output)?;
    let doc = Document::load(input).map_err(|e| AppError::msg(format!("Cannot read PDF: {e}")))?;
    if doc.is_encrypted() {
        return Err(AppError::msg("This PDF is password protected. Remove the protection in a PDF tool first."));
    }
    let pages: Vec<u32> = doc.get_pages().keys().copied().collect();
    let text = doc
        .extract_text_with_limit(&pages, 64 * 1024 * 1024)
        .map_err(|e| AppError::msg(format!("Cannot extract text from this PDF: {e}")))?;
    cancel.check()?;
    // Normalize form-feed page separators to blank lines.
    let clean = text.replace('\u{000c}', "\n\n");
    fs::write(output, clean)?;
    Ok(())
}

/// Optimizes a PDF: removes metadata and compresses streams. Returns (before, after).
pub fn optimize_pdf(input: &Path, output: &Path, remove_metadata: bool, cancel: &CancelToken) -> AppResult<(u64, u64)> {
    cancel.check()?;
    ensure_parent(output)?;
    let before = fs::metadata(input)?.len();
    let mut doc = Document::load(input).map_err(|e| AppError::msg(format!("Cannot read PDF: {e}")))?;
    if doc.is_encrypted() {
        return Err(AppError::msg("This PDF is password protected. Remove the protection in a PDF tool first."));
    }
    if remove_metadata {
        doc.trailer.remove(b"Info");
        if let Ok(catalog) = doc.catalog_mut() {
            catalog.remove(b"Metadata");
            catalog.remove(b"PieceInfo");
        }
        for (_, object) in doc.objects.iter_mut() {
            if let Object::Dictionary(dict) = object {
                let is_info_like = dict.get(b"Producer").is_ok() || dict.get(b"Creator").is_ok() || dict.get(b"Author").is_ok();
                if is_info_like && dict.get(b"Type").is_err() && dict.get(b"Subtype").is_err() {
                    dict.remove(b"Producer");
                    dict.remove(b"Creator");
                    dict.remove(b"Author");
                    dict.remove(b"Title");
                    dict.remove(b"Subject");
                    dict.remove(b"Keywords");
                    dict.remove(b"CreationDate");
                    dict.remove(b"ModDate");
                }
            }
        }
    }
    cancel.check()?;
    // Re-compress all uncompressed streams.
    for (_, object) in doc.objects.iter_mut() {
        if let Object::Stream(stream) = object {
            if !stream.dict.has(b"Filter") {
                let _ = stream.compress();
            } else {
                // Re-pack Flate streams with the highest compression level.
                if let Ok(filters) = stream.dict.get(b"Filter") {
                    let is_flate = match filters {
                        Object::Name(n) => n == b"FlateDecode",
                        Object::Array(arr) => arr.len() == 1 && arr.first().and_then(|o| o.as_name().ok()) == Some(b"FlateDecode".as_slice()),
                        _ => false,
                    };
                    if is_flate {
                        if let Ok(data) = stream.decompressed_content() {
                            if data.len() > 64 {
                                stream.dict.remove(b"Filter");
                                stream.dict.remove(b"DecodeParms");
                                stream.set_plain_content(data);
                                let _ = stream.compress();
                            }
                        }
                    }
                }
            }
        }
    }
    doc.prune_objects();
    cancel.check()?;
    doc.compress();
    doc.save(output).map_err(|e| AppError::msg(format!("Cannot write PDF: {e}")))?;
    let after = fs::metadata(output)?.len();
    Ok((before, after))
}

// ---------------------------------------------------------------------------
// Spreadsheets
// ---------------------------------------------------------------------------

fn read_csv_rows(input: &Path) -> AppResult<Vec<Vec<String>>> {
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .from_path(input)
        .map_err(|e| AppError::msg(format!("Cannot read CSV: {e}")))?;
    let mut rows = Vec::new();
    for rec in reader.records() {
        let rec = rec.map_err(|e| AppError::msg(format!("Cannot read CSV row: {e}")))?;
        rows.push(rec.iter().map(|s| s.to_string()).collect());
        if rows.len() > 1_048_576 {
            return Err(AppError::msg("The spreadsheet has too many rows"));
        }
    }
    Ok(rows)
}

fn read_sheet_rows(input: &Path) -> AppResult<Vec<Vec<String>>> {
    use calamine::Reader;
    let ext = ext_of(input);
    if ext == "csv" {
        return read_csv_rows(input);
    }
    let mut workbook = calamine::open_workbook_auto(input)
        .map_err(|e| AppError::msg(format!("Cannot open spreadsheet: {e}")))?;
    let names = workbook.sheet_names();
    let first = names.first().ok_or_else(|| AppError::msg("The workbook has no sheets"))?;
    let range = workbook
        .worksheet_range(first)
        .map_err(|e| AppError::msg(format!("Cannot read worksheet: {e}")))?;
    let mut rows = Vec::new();
    for row in range.rows() {
        rows.push(row.iter().map(|c| c.to_string()).collect::<Vec<String>>());
        if rows.len() > 1_048_576 {
            return Err(AppError::msg("The spreadsheet has too many rows"));
        }
    }
    Ok(rows)
}

fn write_csv_rows(rows: &[Vec<String>], output: &Path) -> AppResult<()> {
    let mut writer = csv::WriterBuilder::new().from_path(output).map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
    for row in rows {
        writer.write_record(row.iter().map(|s| s.as_str())).map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
    }
    writer.flush().map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
    Ok(())
}

fn write_xlsx_rows(rows: &[Vec<String>], output: &Path) -> AppResult<()> {
    let mut workbook = rust_xlsxwriter::Workbook::new();
    let sheet = workbook.add_worksheet();
    for (r, row) in rows.iter().enumerate() {
        if r >= 1_048_576 {
            break;
        }
        for (c, cell) in row.iter().enumerate() {
            if c >= 16_384 || cell.is_empty() {
                continue;
            }
            sheet
                .write_string(r as u32, c as u16, cell.as_str())
                .map_err(|e| AppError::msg(format!("Cannot write XLSX: {e}")))?;
        }
    }
    workbook.save(output).map_err(|e| AppError::msg(format!("Cannot write XLSX: {e}")))?;
    Ok(())
}

fn rows_to_html(rows: &[Vec<String>], title: &str) -> String {
    let mut out = format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>body{{font-family:Segoe UI,Arial,sans-serif;margin:2rem}}table{{border-collapse:collapse}}td,th{{border:1px solid #bbb;padding:4px 8px;text-align:left}}</style>\n</head>\n<body>\n<table>\n",
        escape_html(title)
    );
    for (i, row) in rows.iter().enumerate() {
        out.push_str("<tr>");
        let tag = if i == 0 { "th" } else { "td" };
        for cell in row {
            out.push_str(&format!("<{tag}>{}</{tag}>", escape_html(cell)));
        }
        out.push_str("</tr>\n");
    }
    out.push_str("</table>\n</body>\n</html>\n");
    out
}

fn rows_to_text(rows: &[Vec<String>]) -> String {
    rows.iter()
        .map(|r| r.join("\t"))
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// Native conversion entry point
// ---------------------------------------------------------------------------

/// Returns true when `convert_native` can handle this conversion without LibreOffice.
pub fn native_supports(from: &str, target: &str) -> bool {
    let from = from.to_lowercase();
    let target = target.to_lowercase();
    if TEXT_DOC_EXTS.contains(&from.as_str()) {
        NATIVE_DOC_TARGETS.contains(&target.as_str())
    } else if SHEET_READ_EXTS.contains(&from.as_str()) {
        SHEET_TARGETS.contains(&target.as_str())
    } else if from == "pdf" {
        PDF_TARGETS.contains(&target.as_str())
    } else if from == "epub" {
        EPUB_NATIVE_TARGETS.contains(&target.as_str())
    } else {
        false
    }
}

pub const EPUB_NATIVE_TARGETS: &[&str] = &["txt", "html"];

/// Reads the text of an EPUB (a ZIP of XHTML documents) without external tools.
fn read_epub_text(input: &Path) -> AppResult<String> {
    let file = fs::File::open(input).map_err(|e| AppError::msg(format!("Cannot open the EPUB file: {e}")))?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| AppError::msg("The file is not a valid EPUB (e-book) file: it is damaged or has the wrong extension."))?;
    let mut names: Vec<String> = Vec::new();
    for i in 0..zip.len() {
        if let Ok(entry) = zip.by_index(i) {
            let name = entry.name().to_string();
            let lower = name.to_lowercase();
            if lower.ends_with(".xhtml") || lower.ends_with(".html") || lower.ends_with(".htm") {
                names.push(name);
            }
        }
    }
    names.sort();
    let mut parts: Vec<String> = Vec::new();
    let mut total = 0usize;
    for name in names {
        let mut entry = match zip.by_name(&name) {
            Ok(e) => e,
            Err(_) => continue,
        };
        if entry.size() > 32 * 1024 * 1024 {
            continue;
        }
        let mut text = String::new();
        use std::io::Read;
        if entry.read_to_string(&mut text).is_err() {
            continue;
        }
        total += text.len();
        if total > 128 * 1024 * 1024 {
            return Err(AppError::msg("The EPUB file is too large to convert (more than 128 MB of text)."));
        }
        let plain = html_to_text(&text);
        if !plain.trim().is_empty() {
            parts.push(plain);
        }
    }
    if parts.is_empty() {
        return Err(AppError::msg("No readable text was found in this EPUB file."));
    }
    Ok(parts.join("\n\n"))
}

pub fn convert_native(input: &Path, output: &Path, target: &str, cancel: &CancelToken) -> AppResult<()> {
    cancel.check()?;
    ensure_parent(output)?;
    let from = ext_of(input);
    let target = target.to_lowercase();
    if from == "pdf" && target == "txt" {
        return pdf_to_text(input, output, cancel);
    }
    if from == "epub" {
        let text = read_epub_text(input)?;
        cancel.check()?;
        return match target.as_str() {
            "txt" => fs::write(output, &text).map_err(Into::into),
            "html" => fs::write(output, text_to_html_doc(&text, &output_title(output))).map_err(Into::into),
            other => Err(AppError::msg(format!("Converting an epub e-book to {other} is not supported"))),
        };
    }
    if SHEET_READ_EXTS.contains(&from.as_str()) {
        let rows = read_sheet_rows(input)?;
        cancel.check()?;
        return match target.as_str() {
            "csv" => write_csv_rows(&rows, output),
            "xlsx" => write_xlsx_rows(&rows, output),
            "html" => fs::write(output, rows_to_html(&rows, &output_title(output))).map_err(Into::into),
            "txt" => fs::write(output, rows_to_text(&rows)).map_err(Into::into),
            other => Err(AppError::msg(format!("Converting a {from} spreadsheet to {other} is not supported"))),
        };
    }
    if TEXT_DOC_EXTS.contains(&from.as_str()) {
        let text = read_plain(input, &from)?;
        cancel.check()?;
        return match target.as_str() {
            "txt" => fs::write(output, &text).map_err(Into::into),
            "html" => fs::write(output, text_to_html_doc(&text, &output_title(output))).map_err(Into::into),
            "rtf" => fs::write(output, text_to_rtf(&text)).map_err(Into::into),
            "pdf" => text_to_pdf(&text, output),
            other => Err(AppError::msg(format!("Converting a {from} document to {other} is not supported"))),
        };
    }
    Err(AppError::msg(format!("Converting {from} to {target} is not supported by the built-in engine")))
}

fn output_title(output: &Path) -> String {
    output.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Document".into())
}

// ---------------------------------------------------------------------------
// LibreOffice requirement (the adapter itself lives in libreoffice.rs)
// ---------------------------------------------------------------------------

/// True when the extension is one that only LibreOffice can handle (docx, pptx, odt, epub ...).
pub fn needs_libreoffice(ext: &str) -> bool {
    let ext = ext.to_lowercase();
    DOC_EXTS.contains(&ext.as_str()) || SLIDE_EXTS.contains(&ext.as_str()) || EBOOK_EXTS.contains(&ext.as_str()) || SHEET_EXTS.contains(&ext.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("filepool_docs_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn html_to_text_strips_markup() {
        let html = "<html><head><style>p{color:red}</style><title>T</title></head><body><h1>Hello</h1><p>World &amp; friends</p><script>alert(1)</script></body></html>";
        let text = html_to_text(html);
        assert!(text.contains("Hello"));
        assert!(text.contains("World & friends"));
        assert!(!text.contains("alert"));
        assert!(!text.contains("color:red"));
    }

    #[test]
    fn rtf_to_text_reads_basic_rtf() {
        let rtf = r"{\rtf1\ansi\deff0{\fonttbl{\f0 Arial;}}\f0\fs20 Hello \{world\}\par Second line}";
        let text = rtf_to_text(rtf);
        assert!(text.contains("Hello {world}"));
        assert!(text.contains("Second line"));
        assert!(!text.contains("Arial"));
    }

    #[test]
    fn pdf_roundtrip_text() {
        let dir = temp_dir("pdf");
        let txt = dir.join("in.txt");
        fs::write(&txt, "FilePool PDF test line one.\nSecond line with (parentheses) and \\slash.\n").unwrap();
        let pdf = dir.join("out.pdf");
        let cancel = CancelToken::new();
        convert_native(&txt, &pdf, "pdf", &cancel).unwrap();
        assert!(fs::metadata(&pdf).unwrap().len() > 200);
        let back = dir.join("back.txt");
        convert_native(&pdf, &back, "txt", &cancel).unwrap();
        let text = fs::read_to_string(&back).unwrap();
        assert!(text.contains("FilePool PDF test line one."));
        assert!(text.contains("(parentheses)"));
        // Optimize keeps the PDF readable and removes metadata.
        let opt = dir.join("opt.pdf");
        let (before, after) = optimize_pdf(&pdf, &opt, true, &cancel).unwrap();
        assert!(before > 0 && after > 0);
        let back2 = dir.join("back2.txt");
        convert_native(&opt, &back2, "txt", &cancel).unwrap();
        assert!(fs::read_to_string(&back2).unwrap().contains("FilePool PDF test line one."));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sheet_roundtrip_csv_xlsx_html() {
        let dir = temp_dir("sheet");
        let csv_path = dir.join("data.csv");
        fs::write(&csv_path, "name,qty\nApple,3\nBanana,10\n").unwrap();
        let cancel = CancelToken::new();
        let xlsx = dir.join("data.xlsx");
        convert_native(&csv_path, &xlsx, "xlsx", &cancel).unwrap();
        let back_csv = dir.join("back.csv");
        convert_native(&xlsx, &back_csv, "csv", &cancel).unwrap();
        let text = fs::read_to_string(&back_csv).unwrap();
        assert!(text.contains("Apple") && text.contains("10"));
        let html = dir.join("data.html");
        convert_native(&csv_path, &html, "html", &cancel).unwrap();
        let html_text = fs::read_to_string(&html).unwrap();
        assert!(html_text.contains("<table>") && html_text.contains("Banana"));
        let _ = fs::remove_dir_all(&dir);
    }
}
