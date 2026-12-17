# Hace que ytm-server arranque solo al iniciar sesión en Windows, con tu usuario (así usa
# tu token.txt de siempre). Correlo vos en PowerShell, no desde la app de Claude:
#   powershell -ExecutionPolicy Bypass -File scripts\windows\instalar-inicio.ps1
# -SinSuspension además evita que la PC se suspenda enchufada (si no, el celu pierde el
# servidor cuando la PC se duerme).

param(
    [string]$Exe = "",
    [switch]$SinSuspension
)

$ErrorActionPreference = "Stop"
$name = "YTML servidor"
$script = Join-Path $PSScriptRoot "iniciar-servidor.ps1"

$arg = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
if ($Exe) { $arg += " -Exe `"$Exe`"" }

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Description "Arranca ytm-server (YTML) al iniciar sesion" -Force | Out-Null
Write-Output "Listo: la tarea '$name' arranca el servidor cada vez que iniciás sesión."

if ($SinSuspension) {
    powercfg /change standby-timeout-ac 0
    Write-Output "La PC ya no se suspende sola mientras esté enchufada (la pantalla sí se apaga)."
}

Start-ScheduledTask -TaskName $name
Start-Sleep -Seconds 3
try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:8787/health" -TimeoutSec 5
    Write-Output "Servidor andando: $($r.Content)"
} catch {
    Write-Output "Todavía no responde; mirá $env:LOCALAPPDATA\ytm-server\ytm-server.err.log"
}
