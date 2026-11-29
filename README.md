# iPxSSH

SSH- und SFTP-Client für Windows, gebaut mit Tauri 2, React und Rust ([russh](https://github.com/Eugeny/russh)).

- Terminal (xterm.js) mit Tabs
- Dateibrowser lokal <-> Server mit Drag & Drop, Editor (Monaco)
- Passwörter landen im Windows-Anmeldeinformationsspeicher
- SSH-Keys erzeugen und auf dem Server eintragen
- Hotkey-Leiste für wiederkehrende Befehle (`@sleep`, `@wait`)
- Updates kommen automatisch über GitHub Releases

## Installieren

Den aktuellen `iPxSSH_x.y.z_x64-setup.exe` unter [Releases](https://github.com/iPlexy/iPxSSH/releases/latest) laden und ausführen.

## Selbst bauen

```
npm install
npm run tauri dev
```

Release-Build: `npm run tauri build`. Für signierte Update-Pakete muss `TAURI_SIGNING_PRIVATE_KEY_PATH` gesetzt sein.
