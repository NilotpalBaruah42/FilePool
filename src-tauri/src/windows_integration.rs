//! Windows Explorer context menu entries (per-user, HKCU only) and cleanup.
//! Entries are registered under SystemFileAssociations per file type so each menu shows
//! only the actions that make sense for that type.

use crate::config::WindowsSettings;
use crate::error::{AppError, AppResult};
use crate::types::{ARCHIVE_EXTS, AUDIO_EXTS, DOC_EXTS, EBOOK_EXTS, IMAGE_EXTS, SHEET_EXTS, SLIDE_EXTS, VIDEO_EXTS};
use serde::Serialize;
use std::path::Path;

pub const VERBS: &[&str] = &["Convert", "Optimize", "Enhance", "CreateArchive", "ExtractArchive", "Open"];

#[derive(Serialize, Clone, Debug, Default)]
pub struct ShellStatus {
    pub installed: bool,
    pub verb_count: usize,
}

#[cfg(windows)]
mod imp {
    use super::*;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_ALL_ACCESS, KEY_READ};
    use winreg::RegKey;

    const CLASSES: &str = "Software\\Classes";

    fn verb_enabled(settings: &WindowsSettings, verb: &str) -> bool {
        match verb {
            "Convert" => settings.convert,
            "Optimize" => settings.optimize,
            "Enhance" => settings.enhance,
            "CreateArchive" => settings.create_archive,
            "ExtractArchive" => settings.extract_archive,
            "Open" => settings.open_with,
            _ => false,
        }
    }

    fn verb_label(verb: &str) -> &'static str {
        match verb {
            "Convert" => "Convert with FilePool",
            "Optimize" => "Compress / Optimize with FilePool",
            "Enhance" => "Enhance / Expand with FilePool",
            "CreateArchive" => "Add to FilePool archive",
            "ExtractArchive" => "Extract with FilePool",
            "Open" => "Open with FilePool",
            _ => "FilePool",
        }
    }

    fn flag_for(verb: &str) -> &'static str {
        match verb {
            "Convert" => "--convert",
            "Optimize" => "--optimize",
            "Enhance" => "--enhance",
            "CreateArchive" => "--archive-create",
            "ExtractArchive" => "--archive-extract",
            "Open" => "--open",
            _ => "--open",
        }
    }

    fn write_verb(parent: &str, verb: &str, exe: &str, arg: &str) -> AppResult<()> {
        let key_path = format!("{parent}\\FilePool.{verb}");
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(&key_path)
            .map_err(|e| AppError::msg(format!("Cannot write the Explorer menu key: {e}")))?;
        key.set_value("", &verb_label(verb)).map_err(|e| AppError::msg(format!("Cannot write menu label: {e}")))?;
        // Document = one call with all selected files. Explorer uses this for multi-select.
        key.set_value("MultiSelectModel", &"Document").map_err(|e| AppError::msg(format!("Cannot write menu option: {e}")))?;
        key.set_value("Icon", &format!("{exe},0")).ok();
        let (cmd, _) = key
            .create_subkey("command")
            .map_err(|e| AppError::msg(format!("Cannot write menu command key: {e}")))?;
        let command = format!("\"{exe}\" {} \"{}\"", flag_for(verb), arg);
        cmd.set_value("", &command).map_err(|e| AppError::msg(format!("Cannot write menu command: {e}")))?;
        Ok(())
    }

    fn delete_tree_if_exists(path: &str) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey_with_flags(path, KEY_READ) {
            drop(key);
            if let Ok(parent_path) = path.rfind('\\').map(|i| &path[..i]).ok_or(()) {
                if let Ok(parent) = hkcu.open_subkey_with_flags(parent_path, KEY_ALL_ACCESS) {
                    let leaf = path[path.rfind('\\').map(|i| i + 1).unwrap_or(0)..].to_string();
                    let _ = parent.delete_subkey_all(leaf);
                }
            }
        }
    }

    /// Deletes every FilePool.* verb that belongs to the given verb list.
    fn cleanup_verbs(parent: &str) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let mut to_delete: Vec<String> = Vec::new();
        if let Ok(key) = hkcu.open_subkey_with_flags(parent, KEY_READ) {
            for name in key.enum_keys().flatten() {
                if name.starts_with("FilePool.") {
                    to_delete.push(name);
                }
            }
        }
        if !to_delete.is_empty() {
            if let Ok(key) = hkcu.open_subkey_with_flags(parent, KEY_ALL_ACCESS) {
                for name in to_delete {
                    let _ = key.delete_subkey_all(name);
                }
            }
        }
    }

    fn all_parents() -> Vec<String> {
        let mut parents: Vec<String> = Vec::new();
        let mut add = |p: String| {
            if !parents.contains(&p) {
                parents.push(p);
            }
        };
        for ext in IMAGE_EXTS.iter().chain(AUDIO_EXTS.iter()).chain(VIDEO_EXTS.iter()).chain(DOC_EXTS.iter()).chain(SHEET_EXTS.iter()).chain(SLIDE_EXTS.iter()).chain(EBOOK_EXTS.iter()) {
            add(format!("{CLASSES}\\SystemFileAssociations\\.{ext}\\shell"));
        }
        add(format!("{CLASSES}\\SystemFileAssociations\\.pdf\\shell"));
        for ext in ARCHIVE_EXTS {
            add(format!("{CLASSES}\\SystemFileAssociations\\.{ext}\\shell"));
        }
        add(format!("{CLASSES}\\*\\shell"));
        add(format!("{CLASSES}\\Directory\\shell"));
        add(format!("{CLASSES}\\Directory\\Background\\shell"));
        parents
    }

    pub fn unregister() -> AppResult<()> {
        for p in all_parents() {
            cleanup_verbs(&p);
        }
        Ok(())
    }

    fn type_exts() -> Vec<(String, Vec<&'static str>)> {
        let mut table: Vec<(String, Vec<&'static str>)> = Vec::new();
        for ext in IMAGE_EXTS.iter().chain(AUDIO_EXTS.iter()).chain(VIDEO_EXTS.iter()) {
            table.push(((*ext).to_string(), vec!["Convert", "Optimize", "Enhance"]));
        }
        table.push(("pdf".into(), vec!["Convert", "Optimize"]));
        for ext in DOC_EXTS.iter().chain(SHEET_EXTS.iter()).chain(SLIDE_EXTS.iter()).chain(EBOOK_EXTS.iter()) {
            table.push(((*ext).to_string(), vec!["Convert"]));
        }
        for ext in ARCHIVE_EXTS {
            table.push(((*ext).to_string(), vec!["ExtractArchive"]));
        }
        table
    }

    pub fn register(settings: &WindowsSettings, exe: &Path) -> AppResult<()> {
        unregister()?;
        if !settings.enabled {
            return Ok(());
        }
        let exe_str = exe.to_string_lossy().to_string();
        for (ext, verbs) in type_exts() {
            let parent = format!("{CLASSES}\\SystemFileAssociations\\.{ext}\\shell");
            for verb in verbs {
                if verb_enabled(settings, verb) {
                    write_verb(&parent, verb, &exe_str, "%1")?;
                }
            }
        }
        if verb_enabled(settings, "CreateArchive") {
            write_verb(&format!("{CLASSES}\\Directory\\shell"), "CreateArchive", &exe_str, "%1")?;
            // Background menu: %V is the folder that is open.
            write_verb(&format!("{CLASSES}\\Directory\\Background\\shell"), "CreateArchive", &exe_str, "%V")?;
        }
        if verb_enabled(settings, "Open") {
            write_verb(&format!("{CLASSES}\\*\\shell"), "Open", &exe_str, "%1")?;
            write_verb(&format!("{CLASSES}\\Directory\\shell"), "Open", &exe_str, "%1")?;
        }
        Ok(())
    }

    pub fn status() -> ShellStatus {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let mut count = 0usize;
        for p in all_parents() {
            if let Ok(key) = hkcu.open_subkey_with_flags(&p, KEY_READ) {
                for name in key.enum_keys().flatten() {
                    if name.starts_with("FilePool.") {
                        count += 1;
                    }
                }
            }
        }
        ShellStatus { installed: count > 0, verb_count: count }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn unregister() -> AppResult<()> {
        Ok(())
    }
    pub fn register(_settings: &WindowsSettings, _exe: &Path) -> AppResult<()> {
        Err(AppError::msg("Explorer integration is only available on Windows"))
    }
    pub fn status() -> ShellStatus {
        ShellStatus::default()
    }
}

pub fn register(settings: &WindowsSettings, exe: &Path) -> AppResult<()> {
    imp::register(settings, exe)
}

pub fn unregister() -> AppResult<()> {
    imp::unregister()
}

pub fn status() -> ShellStatus {
    imp::status()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn register_and_unregister_context_menu() {
        // Work only with FilePool.* keys, which this test creates and removes.
        let _ = unregister();
        let before = status();
        let mut s = WindowsSettings::default();
        s.enabled = true;
        let exe = Path::new(r"C:\Program Files\FilePool\filepool.exe");
        register(&s, exe).unwrap();
        let after = status();
        assert!(after.installed);
        assert!(after.verb_count > before.verb_count);
        // The command for .png convert must point to the exe with the convert flag.
        {
            use winreg::enums::HKEY_CURRENT_USER;
            use winreg::RegKey;
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let key = hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.png\shell\FilePool.Convert\command")
                .unwrap();
            let cmd: String = key.get_value("").unwrap();
            assert!(cmd.contains("--convert \"%1\""));
            assert!(cmd.contains("filepool.exe"));
            let label: String = hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.png\shell\FilePool.Convert")
                .unwrap()
                .get_value("")
                .unwrap();
            assert_eq!(label, "Convert with FilePool");
            // Archives have extract, not convert.
            assert!(hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.zip\shell\FilePool.ExtractArchive")
                .is_ok());
            assert!(hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.zip\shell\FilePool.Convert")
                .is_err());
        }
        // Disabling a verb removes it.
        s.convert = false;
        register(&s, exe).unwrap();
        {
            use winreg::enums::HKEY_CURRENT_USER;
            use winreg::RegKey;
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            assert!(hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.png\shell\FilePool.Convert")
                .is_err());
            assert!(hkcu
                .open_subkey(r"Software\Classes\SystemFileAssociations\.png\shell\FilePool.Optimize")
                .is_ok());
        }
        // Off removes everything FilePool added.
        let mut off = WindowsSettings::default();
        off.enabled = false;
        register(&off, exe).unwrap();
        let final_status = status();
        assert!(!final_status.installed || final_status.verb_count == before.verb_count);
        let _ = unregister();
        assert_eq!(status().verb_count, before.verb_count);
    }
}
