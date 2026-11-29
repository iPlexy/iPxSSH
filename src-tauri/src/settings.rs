use std::fs;

use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::{StrErr, R};

fn path(app: &AppHandle) -> R<std::path::PathBuf> {
    let dir = app.path().app_config_dir().s()?;
    fs::create_dir_all(&dir).s()?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn settings_load(app: AppHandle) -> R<Value> {
    Ok(fs::read_to_string(path(&app)?)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Object(Default::default())))
}

#[tauri::command]
pub fn settings_save(app: AppHandle, settings: Value) -> R<()> {
    let p = path(&app)?;
    let tmp = p.with_extension("tmp");
    fs::write(&tmp, serde_json::to_string_pretty(&settings).s()?).s()?;
    fs::rename(&tmp, &p).s()
}
