# Deshace instalar-inicio.ps1: para el servidor y borra la tarea.
& (Join-Path $PSScriptRoot "detener-servidor.ps1")
Unregister-ScheduledTask -TaskName "YTML servidor" -Confirm:$false -ErrorAction SilentlyContinue
Write-Output "Tarea borrada: el servidor ya no arranca solo."
