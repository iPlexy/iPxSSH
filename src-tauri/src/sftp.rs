use std::{path::Path, sync::Arc, time::Instant};

use russh_sftp::client::SftpSession;
use russh_sftp::protocol::OpenFlags;
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::state::{AppState, Conn};
use crate::{StrErr, R};

const MAX_EDIT_SIZE: u64 = 10 * 1024 * 1024;
const CHUNK: usize = 256 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_link: bool,
    pub size: u64,
    // unix timestamp
    pub modified: Option<u64>,
    pub permissions: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteItem {
    pub path: String,
    pub is_dir: bool,
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Progress {
    File { name: String, done: u64, total: u64 },
    Done,
}

pub fn join(dir: &str, name: &str) -> String {
    if dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}/{name}")
    }
}

async fn sftp(conn: &Conn) -> R<Arc<SftpSession>> {
    let mut guard = conn.sftp.lock().await;
    if let Some(s) = guard.as_ref() {
        return Ok(s.clone());
    }
    let ch = conn.handle.channel_open_session().await.s()?;
    ch.request_subsystem(true, "sftp").await.s()?;
    let session = Arc::new(SftpSession::new(ch.into_stream()).await.s()?);
    *guard = Some(session.clone());
    Ok(session)
}

pub(crate) async fn session(state: &AppState, conn_id: &str) -> R<Arc<SftpSession>> {
    let conn = state.conn(conn_id).await?;
    sftp(&conn).await
}

#[tauri::command]
pub async fn sftp_home(state: State<'_, AppState>, conn_id: String) -> R<String> {
    session(&state, &conn_id).await?.canonicalize(".").await.s()
}

#[tauri::command]
pub async fn sftp_list(state: State<'_, AppState>, conn_id: String, path: String) -> R<Vec<Entry>> {
    let s = session(&state, &conn_id).await?;
    let mut out = Vec::new();
    for e in s.read_dir(&path).await.s()? {
        let name = e.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let meta = e.metadata();
        let full = join(&path, &name);
        let is_link = meta.is_symlink();
        let mut is_dir = meta.is_dir();
        if is_link {
            if let Ok(target) = s.metadata(&full).await {
                is_dir = target.is_dir();
            }
        }
        out.push(Entry {
            name,
            path: full,
            is_dir,
            is_link,
            size: meta.size.unwrap_or(0),
            modified: meta.mtime.map(u64::from),
            permissions: meta.permissions,
        });
    }
    Ok(out)
}

#[tauri::command]
pub async fn sftp_mkdir(state: State<'_, AppState>, conn_id: String, path: String) -> R<()> {
    session(&state, &conn_id).await?.create_dir(path).await.s()
}

async fn remove_recursive(s: &SftpSession, path: &str) -> R<()> {
    for e in s.read_dir(path).await.s()? {
        let name = e.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let full = join(path, &name);
        if e.metadata().is_dir() && !e.metadata().is_symlink() {
            Box::pin(remove_recursive(s, &full)).await?;
        } else {
            s.remove_file(&full).await.s()?;
        }
    }
    s.remove_dir(path).await.s()
}

#[tauri::command]
pub async fn sftp_remove(
    state: State<'_, AppState>,
    conn_id: String,
    path: String,
    is_dir: bool,
) -> R<()> {
    let s = session(&state, &conn_id).await?;
    if is_dir {
        remove_recursive(&s, &path).await
    } else {
        s.remove_file(path).await.s()
    }
}

#[tauri::command]
pub async fn sftp_rename(
    state: State<'_, AppState>,
    conn_id: String,
    from: String,
    to: String,
) -> R<()> {
    session(&state, &conn_id).await?.rename(from, to).await.s()
}

#[tauri::command]
pub async fn sftp_read_text(state: State<'_, AppState>, conn_id: String, path: String) -> R<String> {
    let s = session(&state, &conn_id).await?;
    let size = s.metadata(&path).await.s()?.size.unwrap_or(0);
    if size > MAX_EDIT_SIZE {
        return Err("Datei ist zu groß für den Editor (max. 10 MB)".into());
    }
    let mut f = s.open(&path).await.s()?;
    let mut buf = Vec::with_capacity(size as usize);
    f.read_to_end(&mut buf).await.s()?;
    if buf.iter().take(8000).any(|b| *b == 0) {
        return Err("BINARY".into());
    }
    String::from_utf8(buf).map_err(|_| "BINARY".to_string())
}

#[tauri::command]
pub async fn sftp_write_text(
    state: State<'_, AppState>,
    conn_id: String,
    path: String,
    content: String,
) -> R<()> {
    let s = session(&state, &conn_id).await?;
    let mut f = s
        .open_with_flags(
            &path,
            OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE,
        )
        .await
        .s()?;
    f.write_all(content.as_bytes()).await.s()?;
    f.shutdown().await.s()?;
    Ok(())
}

struct Reporter<'a> {
    ch: &'a Channel<Progress>,
    last: Instant,
}

impl Reporter<'_> {
    fn report(&mut self, name: &str, done: u64, total: u64, force: bool) {
        if force || self.last.elapsed().as_millis() >= 100 {
            self.last = Instant::now();
            let _ = self.ch.send(Progress::File {
                name: name.to_string(),
                done,
                total,
            });
        }
    }
}

async fn upload_file(s: &SftpSession, local: &Path, remote: &str, rep: &mut Reporter<'_>) -> R<()> {
    let name = local.file_name().unwrap_or_default().to_string_lossy().to_string();
    let mut src = tokio::fs::File::open(local).await.s()?;
    let total = src.metadata().await.s()?.len();
    let mut dst = s
        .open_with_flags(remote, OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE)
        .await
        .s()?;
    let mut buf = vec![0u8; CHUNK];
    let mut done = 0u64;
    rep.report(&name, 0, total, true);
    loop {
        let n = src.read(&mut buf).await.s()?;
        if n == 0 {
            break;
        }
        dst.write_all(&buf[..n]).await.s()?;
        done += n as u64;
        rep.report(&name, done, total, false);
    }
    dst.shutdown().await.s()?;
    rep.report(&name, done, total, true);
    Ok(())
}

async fn upload_path(s: &SftpSession, local: &Path, remote_dir: &str, rep: &mut Reporter<'_>) -> R<()> {
    let name = local.file_name().ok_or("Ungültiger Pfad")?.to_string_lossy().to_string();
    let target = join(remote_dir, &name);
    if local.is_dir() {
        let _ = s.create_dir(&target).await; // existiert evtl. schon
        let mut rd = tokio::fs::read_dir(local).await.s()?;
        while let Some(e) = rd.next_entry().await.s()? {
            Box::pin(upload_path(s, &e.path(), &target, rep)).await?;
        }
        Ok(())
    } else {
        upload_file(s, local, &target, rep).await
    }
}

#[tauri::command]
pub async fn sftp_upload(
    state: State<'_, AppState>,
    conn_id: String,
    local_paths: Vec<String>,
    remote_dir: String,
    on_progress: Channel<Progress>,
) -> R<()> {
    let s = session(&state, &conn_id).await?;
    let mut rep = Reporter { ch: &on_progress, last: Instant::now() };
    for p in &local_paths {
        upload_path(&s, Path::new(p), &remote_dir, &mut rep).await?;
    }
    let _ = on_progress.send(Progress::Done);
    Ok(())
}

async fn download_file(s: &SftpSession, remote: &str, local: &Path, rep: &mut Reporter<'_>) -> R<()> {
    let name = remote.rsplit('/').next().unwrap_or(remote).to_string();
    let total = s.metadata(remote).await.s()?.size.unwrap_or(0);
    let mut src = s.open(remote).await.s()?;
    let mut dst = tokio::fs::File::create(local).await.s()?;
    let mut buf = vec![0u8; CHUNK];
    let mut done = 0u64;
    rep.report(&name, 0, total, true);
    loop {
        let n = src.read(&mut buf).await.s()?;
        if n == 0 {
            break;
        }
        dst.write_all(&buf[..n]).await.s()?;
        done += n as u64;
        rep.report(&name, done, total, false);
    }
    dst.flush().await.s()?;
    rep.report(&name, done, total, true);
    Ok(())
}

async fn download_path(
    s: &SftpSession,
    remote: &str,
    is_dir: bool,
    local_dir: &Path,
    rep: &mut Reporter<'_>,
) -> R<()> {
    let name = remote.trim_end_matches('/').rsplit('/').next().unwrap_or("download");
    let target = local_dir.join(name);
    if is_dir {
        tokio::fs::create_dir_all(&target).await.s()?;
        for e in s.read_dir(remote).await.s()? {
            let n = e.file_name();
            if n == "." || n == ".." {
                continue;
            }
            let meta = e.metadata();
            let child_dir = meta.is_dir() && !meta.is_symlink();
            Box::pin(download_path(s, &join(remote, &n), child_dir, &target, rep)).await?;
        }
        Ok(())
    } else {
        download_file(s, remote, &target, rep).await
    }
}

#[tauri::command]
pub async fn sftp_download(
    state: State<'_, AppState>,
    conn_id: String,
    items: Vec<RemoteItem>,
    local_dir: String,
    on_progress: Channel<Progress>,
) -> R<()> {
    let s = session(&state, &conn_id).await?;
    let mut rep = Reporter { ch: &on_progress, last: Instant::now() };
    for it in &items {
        download_path(&s, &it.path, it.is_dir, Path::new(&local_dir), &mut rep).await?;
    }
    let _ = on_progress.send(Progress::Done);
    Ok(())
}
