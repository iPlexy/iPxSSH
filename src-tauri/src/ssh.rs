use std::{collections::HashMap, sync::Arc, time::Duration};

use base64::Engine;
use russh::keys::{self, HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh::{client, ChannelMsg, Disconnect};
use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, State};
use tokio::sync::{mpsc, oneshot, Mutex};

use crate::hosts::{self, AuthMethod};
use crate::state::{AppState, Conn};
use crate::{StrErr, R};

pub enum ShellCmd {
    Data(Vec<u8>),
    Resize(u32, u32),
    Close,
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ShellEvent {
    Data { data: String },
    Exit { code: u32 },
    Closed,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HostKeyPrompt {
    id: String,
    host: String,
    port: u16,
    algorithm: String,
    fingerprint: String,
    // Fingerprint hat sich geändert
    changed: bool,
}

pub struct ClientHandler {
    app: AppHandle,
    host: String,
    port: u16,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let key: &keys::ssh_key::public::KeyData = match server_key {
            PublicKeyOrCertificate::PublicKey { key, .. } => key.key_data(),
            PublicKeyOrCertificate::Certificate(cert) => cert.public_key(),
        };
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
        let known = hosts::known_host_get(&self.app, &self.host, self.port);
        if known.as_deref() == Some(fingerprint.as_str()) {
            return Ok(true);
        }

        let id = uuid::Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        {
            let state = self.app.state::<AppState>();
            state.pending_keys.lock().unwrap().insert(id.clone(), tx);
        }
        let _ = self.app.emit(
            "hostkey-verify",
            HostKeyPrompt {
                id: id.clone(),
                host: self.host.clone(),
                port: self.port,
                algorithm: key.algorithm().to_string(),
                fingerprint: fingerprint.clone(),
                changed: known.is_some(),
            },
        );

        let accepted = matches!(
            tokio::time::timeout(Duration::from_secs(180), rx).await,
            Ok(Ok(true))
        );
        self.app
            .state::<AppState>()
            .pending_keys
            .lock()
            .unwrap()
            .remove(&id);
        if accepted {
            let _ = hosts::known_host_set(&self.app, &self.host, self.port, &fingerprint);
        }
        Ok(accepted)
    }
}

#[tauri::command]
pub fn hostkey_answer(state: State<'_, AppState>, id: String, accept: bool) {
    if let Some(tx) = state.pending_keys.lock().unwrap().remove(&id) {
        let _ = tx.send(accept);
    }
}

// + NIST-Kurven für Server ohne curve25519
fn compat_preferred() -> russh::Preferred {
    use russh::kex;
    let mut p = russh::Preferred::default();
    let mut list: Vec<kex::Name> = p.kex.to_vec();
    let pos = list.iter().position(|n| *n == kex::CURVE25519_PRE_RFC_8731).map_or(0, |i| i + 1);
    for (i, n) in [kex::ECDH_SHA2_NISTP256, kex::ECDH_SHA2_NISTP384, kex::ECDH_SHA2_NISTP521].into_iter().enumerate() {
        if !list.contains(&n) {
            list.insert(pos + i, n);
        }
    }
    p.kex = list.into();
    p
}

// Fehlercodes fürs Frontend: SECRET_REQUIRED, AUTH_FAILED, HOSTKEY_REJECTED, TIMEOUT
#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    host_id: String,
    secret: Option<String>,
    save_secret: bool,
    timeout_secs: Option<u64>,
    keepalive_secs: Option<u64>,
) -> R<String> {
    let timeout_secs = timeout_secs.unwrap_or(15).clamp(3, 300);
    let keepalive = keepalive_secs.unwrap_or(30);
    // Safe-Hosts gibts nur im Speicher
    let safe = state.safe_hosts.lock().unwrap().get(&host_id).cloned();
    let host = match safe.as_ref().and_then(|s| s.host.clone()) {
        Some(h) => h,
        None => hosts::find_host(&app, &host_id)?,
    };
    let user_secret = secret.filter(|s| !s.is_empty());
    let secret = match &safe {
        Some(s) => user_secret.clone().or_else(|| match host.auth {
            AuthMethod::Password => s.password.clone(),
            AuthMethod::Key => s.passphrase.clone(),
        }),
        None => user_secret.clone().or_else(|| hosts::secret_get(&host.id)),
    };
    let key_data = safe.as_ref().and_then(|s| s.key_data.clone());

    let config = Arc::new(client::Config {
        inactivity_timeout: None,
        keepalive_interval: (keepalive > 0).then(|| Duration::from_secs(keepalive)),
        nodelay: true,
        keepalive_max: 4,
        preferred: compat_preferred(),
        // Hetzner Storage Box & co. können nur 2048er DH-Gruppen
        gex: client::GexParams::new(2048, 4096, 8192).s()?,
        ..Default::default()
    });
    let handler = ClientHandler {
        app: app.clone(),
        host: host.host.clone(),
        port: host.port,
    };

    // Timeout nur für TCP, der Handshake braucht wegen Host-Key-Dialog länger
    let stream = match tokio::time::timeout(
        Duration::from_secs(timeout_secs),
        tokio::net::TcpStream::connect((host.host.as_str(), host.port)),
    )
    .await
    {
        Err(_) => return Err("TIMEOUT".into()),
        Ok(Err(e)) => return Err(e.to_string()),
        Ok(Ok(s)) => s,
    };
    let _ = stream.set_nodelay(true);

    let mut handle = match tokio::time::timeout(
        Duration::from_secs(timeout_secs + 180),
        client::connect_stream(config, stream, handler),
    )
    .await
    {
        Err(_) => return Err("TIMEOUT".into()),
        Ok(Err(russh::Error::UnknownKey)) => return Err("HOSTKEY_REJECTED".into()),
        Ok(Err(e)) => return Err(e.to_string()),
        Ok(Ok(h)) => h,
    };

    let ok = match host.auth {
        AuthMethod::Password => {
            let Some(pw) = secret.as_deref() else {
                return Err("SECRET_REQUIRED".into());
            };
            handle
                .authenticate_password(&host.username, pw)
                .await
                .s()?
                .success()
        }
        AuthMethod::Key => {
            if host.key_path.trim().is_empty() && key_data.is_none() {
                return Err("Kein Schlüssel angegeben".into());
            }
            let loaded = match &key_data {
                Some(pem) => keys::decode_secret_key(pem, secret.as_deref()),
                None => keys::load_secret_key(&host.key_path, secret.as_deref()),
            };
            let key = match loaded {
                Ok(k) => k,
                Err(e) => {
                    let msg = e.to_string();
                    let lower = msg.to_lowercase();
                    if lower.contains("encrypted") || lower.contains("passphrase") || lower.contains("decrypt") {
                        return Err("SECRET_REQUIRED".into());
                    }
                    return Err(format!("Schlüssel konnte nicht geladen werden: {msg}"));
                }
            };
            let hash = handle.best_supported_rsa_hash().await.s()?.flatten();
            handle
                .authenticate_publickey(
                    &host.username,
                    PrivateKeyWithHashAlg::new(Arc::new(key), hash),
                )
                .await
                .s()?
                .success()
        }
    };
    if !ok {
        return Err("AUTH_FAILED".into());
    }

    if save_secret && safe.is_none() {
        if let Some(s) = &user_secret {
            hosts::secret_set(&host.id, s)?;
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    state.conns.lock().await.insert(
        id.clone(),
        Arc::new(Conn {
            handle,
            sftp: Mutex::new(None),
            shells: Mutex::new(HashMap::new()),
        }),
    );
    Ok(id)
}

#[tauri::command]
pub async fn ssh_disconnect(state: State<'_, AppState>, conn_id: String) -> R<()> {
    let conn = state.conns.lock().await.remove(&conn_id);
    if let Some(conn) = conn {
        for (_, tx) in conn.shells.lock().await.drain() {
            let _ = tx.send(ShellCmd::Close);
        }
        if let Some(sftp) = conn.sftp.lock().await.take() {
            let _ = sftp.close().await;
        }
        let _ = conn
            .handle
            .disconnect(Disconnect::ByApplication, "", "de")
            .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_open_shell(
    state: State<'_, AppState>,
    conn_id: String,
    cols: u32,
    rows: u32,
    on_event: Channel<ShellEvent>,
) -> R<String> {
    let conn = state.conn(&conn_id).await?;
    let mut ch = conn.handle.channel_open_session().await.s()?;
    ch.request_pty(false, "xterm-256color", cols, rows, 0, 0, &[])
        .await
        .s()?;
    ch.request_shell(false).await.s()?;

    let (tx, mut rx) = mpsc::unbounded_channel::<ShellCmd>();
    let shell_id = uuid::Uuid::new_v4().to_string();
    conn.shells.lock().await.insert(shell_id.clone(), tx);

    let b64 = base64::engine::general_purpose::STANDARD;
    let conn_weak = Arc::downgrade(&conn);
    let sid = shell_id.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                msg = ch.wait() => match msg {
                    Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                        let _ = on_event.send(ShellEvent::Data { data: b64.encode(&data[..]) });
                    }
                    Some(ChannelMsg::ExitStatus { exit_status }) => {
                        let _ = on_event.send(ShellEvent::Exit { code: exit_status });
                    }
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                    _ => {}
                },
                cmd = rx.recv() => match cmd {
                    Some(ShellCmd::Data(d)) => { let _ = ch.data(&d[..]).await; }
                    Some(ShellCmd::Resize(c, r)) => { let _ = ch.window_change(c, r, 0, 0).await; }
                    Some(ShellCmd::Close) | None => { let _ = ch.close().await; break; }
                },
            }
        }
        let _ = on_event.send(ShellEvent::Closed);
        if let Some(conn) = conn_weak.upgrade() {
            conn.shells.lock().await.remove(&sid);
        }
    });

    Ok(shell_id)
}

async fn shell_send(state: &AppState, conn_id: &str, shell_id: &str, cmd: ShellCmd) -> R<()> {
    let conn = state.conn(conn_id).await?;
    let shells = conn.shells.lock().await;
    let tx = shells.get(shell_id).ok_or("Shell nicht gefunden")?;
    tx.send(cmd).map_err(|_| "Shell geschlossen".to_string())
}

#[tauri::command]
pub async fn ssh_write(
    state: State<'_, AppState>,
    conn_id: String,
    shell_id: String,
    data: String,
) -> R<()> {
    shell_send(&state, &conn_id, &shell_id, ShellCmd::Data(data.into_bytes())).await
}

#[tauri::command]
pub async fn ssh_resize(
    state: State<'_, AppState>,
    conn_id: String,
    shell_id: String,
    cols: u32,
    rows: u32,
) -> R<()> {
    shell_send(&state, &conn_id, &shell_id, ShellCmd::Resize(cols, rows)).await
}

#[tauri::command]
pub async fn ssh_close_shell(
    state: State<'_, AppState>,
    conn_id: String,
    shell_id: String,
) -> R<()> {
    shell_send(&state, &conn_id, &shell_id, ShellCmd::Close).await
}
