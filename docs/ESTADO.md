# Estado del proyecto YTML

Fork de ytm-rs para escuchar YouTube Music desde el celu (PWA) con un servidor propio en la PC.

## Bloques

| # | Bloque | Estado |
| --- | --- | --- |
| 1 | Fork compila en la PC | Hecho |
| 2 | `ytm-core` (núcleo sin interfaz) | Hecho (PR 1) |
| 3 | `ytm-server` (backend mínimo) | Hecho (PR 2) |
| 4 | PWA base | Hecho (PR 3) |
| 5 | Uso fuera de casa (Tailscale, ahorro de datos, arranque automático) | Hecho (PR 4) |
| 6 | Cola, aleatorio, repetir | Hecho (PR 5) |
| 7 | Descargas sin conexión | Hecho (PR 6) |
| 8 | Letras | Hecho (PR 7) |
| 9 | Login con Google | Hecho (PR 8); pendientes de confirmar en `BLOQUE9.md` |
| 10 | Playlists e Inicio personal | Hecho (PR 9, `BLOQUE10.md`) |
| 11 | Audio avanzado | En curso (`BLOQUE11.md`) |

## Cómo correr todo (PC de casa)

- Compilar: `cd C:\Users\Enzu\Documents\YTM-PLAYER\ytm-rs`, `$env:CARGO_TARGET_DIR="F:\ytm-rs-target"`,
  `cargo build --release` (app de escritorio + servidor) y `cd pwa; npm ci; npm run build`.
- Antes de recompilar: `scripts\windows\detener-servidor.ps1`. Después: `scripts\windows\iniciar-servidor.ps1`
  (o reiniciar sesión de Windows: la tarea "YTML servidor" lo arranca sola).
- Celu: `https://desktop-t91h85d.tail7f1ac6.ts.net/` con Tailscale (`tailscale serve --bg 8787`).
- Token: `%APPDATA%\ytm-server\data\token.txt`. Log: `%LOCALAPPDATA%\ytm-server\`.

## Próximo paso

Bloque 11, rama `claude/project-thread-ejugf6`: ya instalado en la PC (rama local `bloque-11-audio`; solo cambia la PWA). Falta
que Enzo lo pruebe en el celu. El ecualizador se queda solo si pasa la prueba con la pantalla bloqueada. Queda para después
la app Android nativa. Siguen por confirmar los pendientes del Bloque 9.

## Al retomar

Leer este archivo, el checklist del bloque (`docs/BLOQUEx.md`), `git log`, `git status` y `git diff` de la rama.
