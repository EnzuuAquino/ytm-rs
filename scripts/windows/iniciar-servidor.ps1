# Arranca ytm-server y lo vuelve a arrancar si se cierra. Lo usa la tarea "YTML servidor"
# (ver instalar-inicio.ps1); también se puede correr a mano.
# El log queda en %LOCALAPPDATA%\ytm-server\ytm-server.err.log (el de la vez anterior, en .old.log).

param(
    [string]$Exe = ""
)

$ErrorActionPreference = "Stop"

if (-not $Exe) {
    $target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "F:\ytm-rs-target" }
    $Exe = Join-Path $target "release\ytm-server.exe"
}
if (-not (Test-Path $Exe)) {
    throw "No encuentro $Exe. Compilalo con: cargo build -p ytm-server --release"
}

$logDir = Join-Path $env:LOCALAPPDATA "ytm-server"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "ytm-server.log"
$err = Join-Path $logDir "ytm-server.err.log"

# Ya hay uno escuchando en 8787: no arrancar otro.
if (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue) {
    Write-Output "Ya hay un servidor en el puerto 8787."
    exit 0
}

while ($true) {
    # El log de la vez anterior queda en .old.log.
    foreach ($f in @($log, $err)) {
        if (Test-Path $f) { Move-Item -Force $f ($f -replace '\.log$', '.old.log') }
    }
    $p = Start-Process -FilePath $Exe -WindowStyle Hidden -PassThru -Wait `
        -RedirectStandardOutput $log -RedirectStandardError $err
    Add-Content -Path $err -Value "---- $(Get-Date -Format s) se cerro (codigo $($p.ExitCode)); arranca otra vez en 10 s"
    Start-Sleep -Seconds 10
}
