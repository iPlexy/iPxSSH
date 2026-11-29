use std::{fs, path::Path, time::UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use crate::sftp::Entry;
use crate::{StrErr, R};

#[tauri::command]
pub fn local_home(app: AppHandle) -> R<String> {
    Ok(app.path().home_dir().s()?.to_string_lossy().to_string())
}

#[tauri::command]
pub fn local_drives() -> Vec<String> {
    if cfg!(windows) {
        (b'A'..=b'Z')
            .map(|c| format!("{}:\\", c as char))
            .filter(|d| Path::new(d).exists())
            .collect()
    } else {
        vec!["/".into()]
    }
}

#[tauri::command]
pub fn local_list(path: String) -> R<Vec<Entry>> {
    let mut out = Vec::new();
    for e in fs::read_dir(&path).s()?.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let meta = e.metadata().ok();
        let is_link = ft.is_symlink();
        let is_dir = if is_link { e.path().is_dir() } else { ft.is_dir() };
        out.push(Entry {
            name: e.file_name().to_string_lossy().to_string(),
            path: e.path().to_string_lossy().to_string(),
            is_dir,
            is_link,
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            modified: meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs()),
            permissions: None,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn local_mkdir(path: String) -> R<()> {
    fs::create_dir_all(path).s()
}

#[tauri::command]
pub fn local_remove(path: String, is_dir: bool) -> R<()> {
    if is_dir {
        fs::remove_dir_all(path).s()
    } else {
        fs::remove_file(path).s()
    }
}
