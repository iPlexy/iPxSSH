use std::{fs, path::PathBuf};

use russh::keys::ssh_key::{
    private::{KeypairData, RsaKeypair},
    Algorithm, EcdsaCurve, HashAlg, LineEnding, PrivateKey, PublicKey,
};
use russh_sftp::protocol::{FileAttributes, OpenFlags};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::state::AppState;
use crate::{StrErr, R};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyInfo {
    pub path: String,
    pub public_key: String,
    pub algorithm: String,
    pub comment: String,
    pub fingerprint: String,
    pub encrypted: bool,
}

fn ssh_dir(app: &AppHandle) -> R<PathBuf> {
    Ok(app.path().home_dir().s()?.join(".ssh"))
}

fn info_from(path: &str, key: &PrivateKey) -> R<KeyInfo> {
    public_info(path, key.public_key(), key.is_encrypted())
}

fn public_info(path: &str, pk: &PublicKey, encrypted: bool) -> R<KeyInfo> {
    Ok(KeyInfo {
        path: path.to_string(),
        public_key: pk.to_openssh().s()?,
        algorithm: pk.algorithm().to_string(),
        comment: pk.comment().to_string(),
        fingerprint: pk.fingerprint(HashAlg::Sha256).to_string(),
        encrypted,
    })
}

#[tauri::command]
pub fn key_default_dir(app: AppHandle) -> R<String> {
    Ok(ssh_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn key_list(app: AppHandle) -> R<Vec<KeyInfo>> {
    let dir = ssh_dir(&app)?;
    let Ok(rd) = fs::read_dir(&dir) else { return Ok(vec![]) };
    let mut out = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        if !p.is_file() || p.extension().is_some_and(|x| x == "pub") {
            continue;
        }
        if e.metadata().map(|m| m.len() > 64 * 1024).unwrap_or(true) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&p) else { continue };
        if !text.contains("BEGIN OPENSSH PRIVATE KEY") {
            continue;
        }
        if let Ok(k) = PrivateKey::from_openssh(&text) {
            if let Ok(i) = info_from(&p.to_string_lossy(), &k) {
                out.push(i);
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

#[tauri::command]
pub fn key_info(path: String) -> R<KeyInfo> {
    let text = fs::read_to_string(&path).s()?;
    match PrivateKey::from_openssh(&text) {
        Ok(k) => info_from(&path, &k),
        Err(_) => {
            // z.B. PEM, dann die .pub daneben nehmen
            let pubtext = fs::read_to_string(format!("{path}.pub"))
                .map_err(|_| "Kein OpenSSH-Schlüssel und keine .pub-Datei gefunden".to_string())?;
            let pk = PublicKey::from_openssh(pubtext.trim()).s()?;
            public_info(&path, &pk, false)
        }
    }
}

#[tauri::command]
pub async fn key_generate(
    kind: String,
    bits: Option<usize>,
    comment: String,
    passphrase: Option<String>,
    path: String,
    overwrite: bool,
) -> R<KeyInfo> {
    tokio::task::spawn_blocking(move || {
        let priv_path = PathBuf::from(&path);
        let pub_path = PathBuf::from(format!("{path}.pub"));
        if !overwrite && (priv_path.exists() || pub_path.exists()) {
            return Err("EXISTS".to_string());
        }
        let mut rng = rand::rng();
        let mut key = match kind.as_str() {
            "ed25519" => PrivateKey::random(&mut rng, Algorithm::Ed25519).s()?,
            "ecdsa" => PrivateKey::random(&mut rng, Algorithm::Ecdsa { curve: EcdsaCurve::NistP256 }).s()?,
            "rsa" => {
                let bits = bits.unwrap_or(4096);
                if ![2048, 3072, 4096].contains(&bits) {
                    return Err("Ungültige RSA-Schlüssellänge".into());
                }
                let kp = RsaKeypair::random(&mut rng, bits).s()?;
                PrivateKey::new(KeypairData::from(kp), "").s()?
            }
            _ => return Err("Unbekannter Schlüsseltyp".into()),
        };
        key.set_comment(comment.trim());
        let stored = match passphrase.as_deref().filter(|p| !p.is_empty()) {
            Some(p) => key.encrypt(&mut rng, p).s()?,
            None => key.clone(),
        };

        if let Some(dir) = priv_path.parent() {
            fs::create_dir_all(dir).s()?;
        }
        let priv_text = stored.to_openssh(LineEnding::LF).s()?;
        fs::write(&priv_path, priv_text.as_bytes()).s()?;
        let info = info_from(&path, &key)?;
        fs::write(&pub_path, format!("{}\n", info.public_key)).s()?;
        Ok(KeyInfo { encrypted: stored.is_encrypted(), ..info })
    })
    .await
    .s()?
}

// true wenn neu eingetragen, false wenn schon drin
#[tauri::command]
pub async fn key_install(state: State<'_, AppState>, conn_id: String, public_key: String) -> R<bool> {
    let pk = PublicKey::from_openssh(public_key.trim()).map_err(|_| "Ungültiger Public Key".to_string())?;
    let line = pk.to_openssh().s()?;
    // nur typ + base64 vergleichen, Kommentar ist egal
    let ident: String = line.split_whitespace().take(2).collect::<Vec<_>>().join(" ");

    let s = crate::sftp::session(&state, &conn_id).await?;
    let home = s.canonicalize(".").await.s()?;
    let dir = crate::sftp::join(&home, ".ssh");
    let file = crate::sftp::join(&dir, "authorized_keys");

    if s.try_exists(&dir).await.unwrap_or(false) == false {
        s.create_dir(&dir).await.s()?;
        let mut a = FileAttributes::empty();
        a.permissions = Some(0o700);
        let _ = s.set_metadata(&dir, a).await;
    }

    let mut existing = String::new();
    if s.try_exists(&file).await.unwrap_or(false) {
        let mut f = s.open(&file).await.s()?;
        f.read_to_string(&mut existing).await.s()?;
    }
    let present = existing.lines().any(|l| {
        let l = l.trim();
        !l.starts_with('#') && l.contains(&ident)
    });
    if present {
        return Ok(false);
    }

    let mut content = existing;
    if !content.is_empty() && !content.ends_with('\n') {
        content.push('\n');
    }
    content.push_str(&line);
    content.push('\n');

    let mut f = s
        .open_with_flags(&file, OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE)
        .await
        .s()?;
    f.write_all(content.as_bytes()).await.s()?;
    f.shutdown().await.s()?;
    let mut a = FileAttributes::empty();
    a.permissions = Some(0o600);
    let _ = s.set_metadata(&file, a).await;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn generate_all_kinds() {
        let Ok(dir) = std::env::var("KEYTEST_DIR") else { return };
        for (kind, pass) in [("ed25519", ""), ("ecdsa", "geheim123"), ("rsa", "")] {
            let path = format!("{dir}/test_{kind}");
            let info = key_generate(kind.into(), Some(2048), "test@ipx".into(), Some(pass.into()), path.clone(), true)
                .await
                .unwrap();
            println!("{kind}: {} {} enc={}", info.algorithm, info.fingerprint, info.encrypted);
            let back = key_info(path).unwrap();
            assert_eq!(back.fingerprint, info.fingerprint);
            assert_eq!(back.encrypted, !pass.is_empty());
        }
    }
}
