# Bloque 5: usar la app fuera de casa

Tailscale (Bloque 4) ya conecta el celu con la PC por internet, también con datos móviles:
no hace falta otro túnel ni abrir puertos. Este bloque hace que eso ande bien afuera:
el servidor siempre prendido, menos datos por canción y que la música siga cuando la
señal se corta un rato.

Queda afuera a propósito: publicar el servidor en internet sin Tailscale (Tailscale Funnel,
Cloudflare Tunnel, abrir un puerto). Con eso cualquiera podría intentar entrar y la clave
sería la única defensa.

## Usarla con datos

1. En el celu, la app de Tailscale conectada (se puede dejar siempre activa: Ajustes de
   Android → VPN → Tailscale → **VPN siempre activa**).
2. Abrir YTML como siempre. Con wifi o con datos, la dirección es la misma
   (`https://nombre-pc.tu-red.ts.net/`).
3. La PC tiene que estar prendida, con sesión iniciada y sin suspenderse (ver abajo).

## Ahorro de datos

Arriba a la derecha está el botón **Alta / Ahorro**. Queda guardado en el celu.

| Modo | Formato | Datos aprox. |
|---|---|---|
| Alta | Opus ~130-160 kbps (itag 251), o AAC 128 kbps (140) | ~1 MB por minuto, ~4 MB por canción |
| Ahorro | Opus ~70 kbps (250) o ~50 kbps (249), o HE-AAC 48 kbps (139) | ~0,4-0,5 MB por minuto |

Al cambiarlo con una canción sonando, sigue desde el mismo segundo en la otra calidad.
Si una canción no tiene las versiones chicas, suena la normal.

En el servidor: `/api/audio/{id}?quality=low` y `/api/resolve/{id}?quality=low`;
`/api/resolve` ahora también dice `kbps`. En `ytm-core` es `Want::Small`.

## Si se corta la señal

Si la conexión se cae (cambio de antena, un túnel, la PC que se reconecta), la app vuelve
a pedir la canción desde el segundo donde iba: espera 1, 3, 6, 12, 20, 30 y 30 segundos
entre intentos (unos 100 s en total), o reintenta apenas el celu vuelve a tener red. Si
pasan 20 s cargando sin sonar, también lo cuenta como corte. Mientras tanto muestra
"Se cortó la conexión, reintentando…". Si no vuelve, tocar reproducir (o play en la
pantalla bloqueada) reintenta desde el mismo lugar.

## Servidor siempre prendido (PC)

Una tarea programada de Windows arranca `ytm-server` cada vez que iniciás sesión, con tu
usuario, así usa tu `token.txt` de siempre. Si el servidor se cierra, lo vuelve a arrancar
a los 10 s. `tailscale serve --bg 8787` ya queda activo después de reiniciar.

Instalar (una vez, desde **tu** PowerShell, no desde la app de Claude):

```powershell
cd C:\Users\Enzu\Documents\YTM-PLAYER\ytm-rs
powershell -ExecutionPolicy Bypass -File scripts\windows\instalar-inicio.ps1 -SinSuspension
```

- `-SinSuspension` hace que la PC no se suspenda sola mientras esté enchufada (la
  pantalla se sigue apagando). Sin eso, cuando la PC se duerme el celu pierde el servidor.
- Usa `F:\ytm-rs-target\release\ytm-server.exe` (o `$env:CARGO_TARGET_DIR`); otro:
  `-Exe C:\ruta\ytm-server.exe`.
- Log: `%LOCALAPPDATA%\ytm-server\ytm-server.err.log` (el de la vez anterior, en
  `ytm-server.err.old.log`).

Otros scripts en `scripts\windows\`:

- `detener-servidor.ps1`: lo para. Hace falta antes de recompilar, porque Windows no deja
  reemplazar el `.exe` mientras está abierto. Después: `Start-ScheduledTask -TaskName "YTML servidor"`.
- `quitar-inicio.ps1`: lo para y borra la tarea.

Límite: arranca al **iniciar sesión**. Si Windows se reinicia solo (actualizaciones) y nadie
entra, no hay servidor hasta que inicies sesión.
