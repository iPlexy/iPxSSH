# Baut einen signierten Release und legt latest.json fürs Update daneben.
# Danach Setup-Exe + latest.json als Release v<version> auf GitHub hochladen.
param([string]$Notes = "")

$ErrorActionPreference = "Stop"
$key = "$env:USERPROFILE\.tauri\ipx-ssh.key"

# Key hat kein Passwort, das lässt sich per Env-Variable nicht sauber übergeben -> selbst signieren
$override = "$env:TEMP\ipx-ssh-nosign.json"
[IO.File]::WriteAllText($override, '{"bundle":{"createUpdaterArtifacts":false}}')
npm run tauri build -- --config $override
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$ver = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
$dir = "src-tauri\target\release\bundle\nsis"
$exe = "iPxSSH_${ver}_x64-setup.exe"

npx tauri signer sign -f $key -p '""' "$dir\$exe"
if ($LASTEXITCODE) { exit $LASTEXITCODE }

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
