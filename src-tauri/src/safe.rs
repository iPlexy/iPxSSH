// Übergabe vom iPxPasswordSafe per Named Pipe (--from-safe <pipe>), Zugangsdaten bleiben nur im RAM

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::hosts::{AuthMethod, Host};
use crate::state::AppState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Payload {
    entry_id: String,
    name: String,
    host: String,
    port: u16,
    username: String,
    auth: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    key_data: String,
    #[serde(default)]
    key_path: String,
    #[serde(default)]
    passphrase: String,
    #[serde(default)]
    view: String,
    #[serde(default)]
    color: String,
}

#[derive(Clone, Default)]
pub struct SafeSecret {
    pub host: Option<Host>,
    pub password: Option<String>,
    pub key_data: Option<String>,
    pub passphrase: Option<String>,
}

impl Drop for SafeSecret {
    fn drop(&mut self) {
        // Speicher überschreiben
        for s in [&mut self.password, &mut self.key_data, &mut self.passphrase].into_iter().flatten() {
            unsafe { s.as_bytes_mut().fill(0) };
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SafeOpen {
    pub host: Host,
    pub view: String,
}

pub fn handle_args(app: &AppHandle, args: &[String]) {
    let Some(i) = args.iter().position(|a| a == "--from-safe") else { return };
    let Some(name) = args.get(i + 1).cloned() else { return };
    if name.is_empty() || name.len() > 80 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = receive(&app, &name).await {
            let _ = app.emit("safe-error", e);
        }
    });
}

#[cfg(windows)]
async fn read_pipe(name: &str) -> Result<Vec<u8>, String> {
    use std::time::Duration;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::windows::named_pipe::ClientOptions;

    let full = format!(r"\\.\pipe\{name}");
    let mut tries = 0;
    let client = loop {
        match ClientOptions::new().open(&full) {
            Ok(c) => break c,
            Err(_) if tries < 20 => {
                tries += 1;
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(e) => return Err(format!("Verbindung zu iPxPasswordSafe fehlgeschlagen: {e}")),
        }
    };
    let mut reader = BufReader::new(client);
    let mut line = Vec::new();
    let read = tokio::time::timeout(Duration::from_secs(10), async {
        // 256k reicht
        let mut limited = (&mut reader).take(256 * 1024);
        use tokio::io::AsyncReadExt;
        limited.read_until(b'\n', &mut line).await
    })
    .await;
    match read {
        Ok(Ok(n)) if n > 0 => {}
        _ => return Err("Keine Daten von iPxPasswordSafe erhalten".into()),
    }
    // ack, danach macht der Safe die Pipe zu
    let _ = reader.get_mut().write_all(b"1").await;
    Ok(line)
}

#[cfg(not(windows))]
async fn read_pipe(_name: &str) -> Result<Vec<u8>, String> {
    Err("Nur unter Windows unterstützt".into())
}

async fn receive(app: &AppHandle, name: &str) -> Result<(), String> {
    let mut raw = read_pipe(name).await?;
    let parsed: Result<Payload, _> = serde_json::from_slice(&raw);
    raw.fill(0);
    let p = parsed.map_err(|e| format!("Ungültige Daten von iPxPasswordSafe: {e}"))?;

    let id = format!("safe-{}", uuid::Uuid::new_v4());
    let auth = if p.auth == "key" { AuthMethod::Key } else { AuthMethod::Password };
    let host = Host {
        id: id.clone(),
        name: p.name.clone(),
        group: String::new(),
        host: p.host.clone(),
        port: if p.port == 0 { 22 } else { p.port },
        username: p.username.clone(),
        auth,
        key_path: p.key_path.clone(),
        color: p.color.clone(),
        icon: String::new(),
        snippets: vec![],
        ephemeral: true,
        safe_entry: p.entry_id.clone(),
    };
    let nonempty = |s: &str| (!s.is_empty()).then(|| s.to_string());
    let secret = SafeSecret {
        host: Some(host.clone()),
        password: nonempty(&p.password),
        key_data: nonempty(&p.key_data),
        passphrase: nonempty(&p.passphrase),
    };
    let view = if p.view == "files" { "files" } else { "terminal" };
    drop(p);

    let state = app.state::<AppState>();
    state.safe_hosts.lock().unwrap().insert(id, secret);
    state.safe_pending.lock().unwrap().push(SafeOpen {
        host,
        view: view.into(),
    });
    let _ = app.emit("safe-open", ());
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub fn safe_take_pending(state: State<'_, AppState>) -> Vec<SafeOpen> {
    std::mem::take(&mut *state.safe_pending.lock().unwrap())
}

#[tauri::command]
pub fn safe_forget(state: State<'_, AppState>, host_id: String) {
    state.safe_hosts.lock().unwrap().remove(&host_id);
}
