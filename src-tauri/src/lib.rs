mod hosts;
mod keygen;
mod local;
mod safe;
mod settings;
mod sftp;
mod ssh;
mod state;

pub(crate) type R<T> = Result<T, String>;

pub(crate) trait StrErr<T> {
    fn s(self) -> R<T>;
}

impl<T, E: std::fmt::Display> StrErr<T> for Result<T, E> {
    fn s(self) -> R<T> {
        self.map_err(|e| e.to_string())
    }
}

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // muss zuerst registriert werden, sonst landen Aufrufe vom Safe nicht im offenen Fenster
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            safe::handle_args(app, &args);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(state::AppState::default())
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            safe::handle_args(app.handle(), &args);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            hosts::hosts_list,
            hosts::host_save,
            hosts::host_delete,
            hosts::host_has_secret,
            hosts::icon_from_file,
            settings::settings_load,
            settings::settings_save,
            ssh::ssh_connect,
            ssh::ssh_disconnect,
            ssh::ssh_open_shell,
            ssh::ssh_write,
            ssh::ssh_resize,
            ssh::ssh_close_shell,
            ssh::hostkey_answer,
            sftp::sftp_home,
            sftp::sftp_list,
            sftp::sftp_mkdir,
            sftp::sftp_remove,
            sftp::sftp_rename,
            sftp::sftp_read_text,
            sftp::sftp_write_text,
            sftp::sftp_upload,
            sftp::sftp_download,
            local::local_home,
            local::local_drives,
            local::local_list,
            local::local_mkdir,
            local::local_remove,
            keygen::key_default_dir,
            keygen::key_list,
            keygen::key_info,
            keygen::key_generate,
            keygen::key_install,
            safe::safe_take_pending,
            safe::safe_forget,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
