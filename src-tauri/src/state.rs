use std::{collections::HashMap, sync::Arc};

use russh::client;
use russh_sftp::client::SftpSession;
use tokio::sync::{mpsc, oneshot, Mutex};

use crate::ssh::{ClientHandler, ShellCmd};
use crate::R;

pub struct Conn {
    pub handle: client::Handle<ClientHandler>,
    pub sftp: Mutex<Option<Arc<SftpSession>>>,
    pub shells: Mutex<HashMap<String, mpsc::UnboundedSender<ShellCmd>>>,
}

#[derive(Default)]
pub struct AppState {
    pub conns: Mutex<HashMap<String, Arc<Conn>>>,
    pub pending_keys: std::sync::Mutex<HashMap<String, oneshot::Sender<bool>>>,
    // Lock für hosts.json / known_hosts.json
    pub file_lock: std::sync::Mutex<()>,
    // Hosts vom Safe (nur RAM)
    pub safe_hosts: std::sync::Mutex<HashMap<String, crate::safe::SafeSecret>>,
    // Safe-Aufrufe, die das Frontend noch nicht abgeholt hat
    pub safe_pending: std::sync::Mutex<Vec<crate::safe::SafeOpen>>,
}

impl AppState {
    pub async fn conn(&self, id: &str) -> R<Arc<Conn>> {
        self.conns
            .lock()
            .await
            .get(id)
            .cloned()
            .ok_or_else(|| "Verbindung nicht gefunden".to_string())
    }
}
