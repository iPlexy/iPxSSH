use std::{collections::HashMap, fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::state::AppState;
use crate::{StrErr, R};

const KEYRING_SERVICE: &str = "ipx-ssh";

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum AuthMethod {
    Password,
    Key,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Host {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub group: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth: AuthMethod,
    #[serde(default)]
    pub key_path: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub icon: String,
    // Format bestimmt das Frontend
    #[serde(default)]
    pub snippets: Vec<serde_json::Value>,
    // kommt vom PasswordSafe, wird nie gespeichert
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub ephemeral: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub safe_entry: String,
}

fn config_file(app: &AppHandle, name: &str) -> R<PathBuf> {
    let dir = app.path().app_config_dir().s()?;
    fs::create_dir_all(&dir).s()?;
    Ok(dir.join(name))
}

fn read_json<T: for<'de> Deserialize<'de> + Default>(path: &PathBuf) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_json<T: Serialize>(path: &PathBuf, value: &T) -> R<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_string_pretty(value).s()?).s()?;
    fs::rename(&tmp, path).s()
}

pub fn load_hosts(app: &AppHandle) -> R<Vec<Host>> {
    Ok(read_json(&config_file(app, "hosts.json")?))
}

pub fn find_host(app: &AppHandle, id: &str) -> R<Host> {
    load_hosts(app)?
        .into_iter()
        .find(|h| h.id == id)
        .ok_or_else(|| "Host nicht gefunden".into())
}

fn entry(host_id: &str) -> R<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, host_id).s()
}

pub fn secret_get(host_id: &str) -> Option<String> {
    entry(host_id).ok()?.get_password().ok()
}

pub fn secret_set(host_id: &str, secret: &str) -> R<()> {
    entry(host_id)?.set_password(secret).s()
}

pub fn secret_delete(host_id: &str) {
    if let Ok(e) = entry(host_id) {
        let _ = e.delete_credential();
    }
}

pub fn known_host_get(app: &AppHandle, host: &str, port: u16) -> Option<String> {
    let path = config_file(app, "known_hosts.json").ok()?;
    let map: HashMap<String, String> = read_json(&path);
    map.get(&format!("{host}:{port}")).cloned()
}

pub fn known_host_set(app: &AppHandle, host: &str, port: u16, fingerprint: &str) -> R<()> {
    let state = app.state::<AppState>();
    let _g = state.file_lock.lock().unwrap();
    let path = config_file(app, "known_hosts.json")?;
    let mut map: HashMap<String, String> = read_json(&path);
    map.insert(format!("{host}:{port}"), fingerprint.to_string());
    write_json(&path, &map)
}

#[tauri::command]
pub fn hosts_list(app: AppHandle) -> R<Vec<Host>> {
    load_hosts(&app)
}

// secret: None = nicht anfassen, "" = löschen
#[tauri::command]
pub fn host_save(
    app: AppHandle,
    state: State<'_, AppState>,
    mut host: Host,
    secret: Option<String>,
) -> R<Host> {
    if host.ephemeral {
        return Err("Hosts aus iPxPasswordSafe werden im Safe gepflegt".into());
    }
    let _g = state.file_lock.lock().unwrap();
    let path = config_file(&app, "hosts.json")?;
    let mut hosts: Vec<Host> = read_json(&path);
    if host.id.is_empty() {
        host.id = uuid::Uuid::new_v4().to_string();
    }
    if host.port == 0 {
        host.port = 22;
    }
    match hosts.iter_mut().find(|h| h.id == host.id) {
        Some(h) => *h = host.clone(),
        None => hosts.push(host.clone()),
    }
    write_json(&path, &hosts)?;
    match secret.as_deref() {
        Some("") => secret_delete(&host.id),
        Some(s) => secret_set(&host.id, s)?,
        None => {}
    }
    Ok(host)
}

#[tauri::command]
pub fn host_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> R<()> {
    let _g = state.file_lock.lock().unwrap();
    let path = config_file(&app, "hosts.json")?;
    let mut hosts: Vec<Host> = read_json(&path);
    hosts.retain(|h| h.id != id);
    write_json(&path, &hosts)?;
    secret_delete(&id);
    Ok(())
}

#[tauri::command]
pub fn icon_from_file(path: String) -> R<String> {
    use base64::Engine;
    const MAX: u64 = 3 * 1024 * 1024;
    let ext = std::path::Path::new(&path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        _ => return Err("Nicht unterstütztes Format (PNG, JPG, SVG, WebP, GIF, ICO)".into()),
    };
    if fs::metadata(&path).s()?.len() > MAX {
        return Err("Bild ist zu groß (max. 3 MB)".into());
    }
    let bytes = fs::read(&path).s()?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
pub fn host_has_secret(id: String) -> bool {
    secret_get(&id).is_some()
}
