//! Local processing history and recent files. Stored as JSON files in the data folder.

use crate::error::{AppError, AppResult};
use crate::types::RecentFile;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct HistoryRecord {
    pub id: String,
    pub title: String,
    pub operation: String,
    pub label: String,
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
    pub status: String,
    pub error: Option<String>,
    pub message: Option<String>,
    pub started_at: f64,
    pub finished_at: f64,
    pub bytes_in: u64,
    pub bytes_out: u64,
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(value)?)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub struct HistoryStore {
    path: PathBuf,
    items: Mutex<Vec<HistoryRecord>>,
}

impl HistoryStore {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("history.json");
        let items = fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str::<Vec<HistoryRecord>>(&t).ok())
            .unwrap_or_default();
        HistoryStore { path, items: Mutex::new(items) }
    }

    pub fn list(&self) -> Vec<HistoryRecord> {
        self.items.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn add(&self, record: HistoryRecord, keep: bool, limit: usize) {
        if !keep {
            return;
        }
        let limit = limit.clamp(1, 5000);
        let snapshot = {
            let mut items = self.items.lock().unwrap_or_else(|e| e.into_inner());
            items.insert(0, record);
            items.truncate(limit);
            items.clone()
        };
        let _ = write_json(&self.path, &snapshot);
    }

    pub fn remove(&self, id: &str) -> bool {
        let removed = {
            let mut items = self.items.lock().unwrap_or_else(|e| e.into_inner());
            let before = items.len();
            items.retain(|r| r.id != id);
            let changed = items.len() != before;
            (changed, items.clone())
        };
        if removed.0 {
            let _ = write_json(&self.path, &removed.1);
        }
        removed.0
    }

    pub fn clear(&self) {
        {
            let mut items = self.items.lock().unwrap_or_else(|e| e.into_inner());
            items.clear();
        }
        let _ = fs::remove_file(&self.path);
    }

    pub fn export_csv(&self, path: &Path) -> AppResult<()> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)?;
            }
        }
        let mut writer = csv::WriterBuilder::new().from_path(path).map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
        let items = self.list();
        writer
            .write_record(["id", "title", "operation", "label", "status", "inputs", "outputs", "bytes_in", "bytes_out", "started_at", "finished_at", "error", "message"])
            .map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
        for r in items {
            let rec = [
                r.id,
                r.title,
                r.operation,
                r.label,
                r.status,
                r.inputs.join("; "),
                r.outputs.join("; "),
                r.bytes_in.to_string(),
                r.bytes_out.to_string(),
                format!("{:.0}", r.started_at),
                format!("{:.0}", r.finished_at),
                r.error.unwrap_or_default(),
                r.message.unwrap_or_default(),
            ];
            writer.write_record(rec).map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
        }
        writer.flush().map_err(|e| AppError::msg(format!("Cannot write CSV: {e}")))?;
        Ok(())
    }
}

pub struct RecentStore {
    path: PathBuf,
    items: Mutex<Vec<RecentFile>>,
}

impl RecentStore {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("recent.json");
        let items = fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str::<Vec<RecentFile>>(&t).ok())
            .unwrap_or_default();
        RecentStore { path, items: Mutex::new(items) }
    }

    pub fn list(&self, limit: usize) -> Vec<RecentFile> {
        let items = self.items.lock().unwrap_or_else(|e| e.into_inner());
        items.iter().take(limit).cloned().collect()
    }

    pub fn add_many(&self, files: Vec<RecentFile>, keep: bool, limit: usize) {
        if !keep || files.is_empty() {
            return;
        }
        let limit = limit.clamp(1, 200);
        let snapshot = {
            let mut items = self.items.lock().unwrap_or_else(|e| e.into_inner());
            for f in files {
                let key = f.path.to_lowercase();
                items.retain(|x| x.path.to_lowercase() != key);
                items.insert(0, f);
            }
            items.truncate(limit);
            items.clone()
        };
        let _ = write_json(&self.path, &snapshot);
    }

    pub fn clear(&self) {
        {
            let mut items = self.items.lock().unwrap_or_else(|e| e.into_inner());
            items.clear();
        }
        let _ = fs::remove_file(&self.path);
    }
}
