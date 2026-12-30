//! Unified error type. All backend errors become a clean, user-facing message
//! (they are serialized as strings for Tauri commands and stored in task history).

use serde::{Serialize, Serializer};
use std::fmt;

#[derive(Debug)]
pub enum AppError {
    Io(std::io::Error),
    Cancelled,
    Message(String),
}

impl AppError {
    pub fn msg(text: impl Into<String>) -> Self {
        AppError::Message(text.into())
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AppError::Io(e) => write!(f, "{e}"),
            AppError::Cancelled => write!(f, "Cancelled by user"),
            AppError::Message(m) => write!(f, "{m}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e)
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

impl From<zip::result::ZipError> for AppError {
    fn from(e: zip::result::ZipError) -> Self {
        AppError::Message(friendly_zip_error(&e))
    }
}

fn friendly_zip_error(e: &zip::result::ZipError) -> String {
    match e {
        zip::result::ZipError::InvalidPassword => "Incorrect password or corrupted encrypted ZIP entry".into(),
        zip::result::ZipError::UnsupportedArchive(m) if m.contains("Password") => {
            "This archive entry is encrypted. Enter the password and try again.".into()
        }
        zip::result::ZipError::UnsupportedArchive(m) => format!("Unsupported ZIP feature: {m}"),
        zip::result::ZipError::Io(io) => format!("Archive I/O error: {io}"),
        other => format!("Archive error: {other}"),
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::Message(format!("Invalid JSON: {e}"))
    }
}

pub type AppResult<T> = Result<T, AppError>;
