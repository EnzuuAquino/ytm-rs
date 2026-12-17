# Para el servidor (por ejemplo, antes de recompilar: Windows no deja reemplazar un .exe
# abierto). Vuelve a arrancar en el próximo inicio de sesión, o ya con:
#   Start-ScheduledTask -TaskName "YTML servidor"
Stop-ScheduledTask -TaskName "YTML servidor" -ErrorAction SilentlyContinue
Get-Process ytm-server -ErrorAction SilentlyContinue | Stop-Process -Force
Write-Output "Servidor parado."
