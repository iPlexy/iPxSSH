# Baut einen signierten Release und legt latest.json fürs Update daneben.
# Danach Setup-Exe + latest.json als Release v<version> auf GitHub hochladen.
param([string]$Notes = "")

$ErrorActionPreference = "Stop"
$key = "$env:USERPROFILE\.tauri\ipx-ssh.key"
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $key -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = '""'

npm run tauri build
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$ver = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
$dir = "src-tauri\target\release\bundle\nsis"
$exe = "iPxSSH_${ver}_x64-setup.exe"

$latest = [ordered]@{
  version   = $ver
  notes     = $Notes
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = @{
    "windows-x86_64" = @{
      signature = (Get-Content "$dir\$exe.sig" -Raw).Trim()
      url       = "https://github.com/iPlexy/iPxSSH/releases/download/v$ver/$exe"
    }
  }
}
[IO.File]::WriteAllText("$PWD\$dir\latest.json", ($latest | ConvertTo-Json -Depth 5))
Write-Host "fertig: $dir\$exe + latest.json"
