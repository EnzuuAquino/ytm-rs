# Bloque 3: backend mínimo (`ytm-server`)

Un servidor HTTP en la PC que busca en YouTube Music y reproduce el audio en el navegador.
Usa `ytm-core` sin iniciar sesión. No toca la app de escritorio.

## Cómo arrancarlo

```powershell
$env:CARGO_TARGET_DIR = "F:\ytm-rs-target"
cargo run -p ytm-server --release
```

Al arrancar muestra en el log la URL de prueba con el token:

```
test page: http://127.0.0.1:8787/test?token=<token>
```

Abrila en el navegador de la PC, buscá una canción y hacé clic para escucharla. Se detiene con Ctrl+C.

Variables opcionales:

- `YTM_SERVER_ADDR`: dónde escucha (por defecto `127.0.0.1:8787`, solo esta PC).
- `YTM_SERVER_DATA`: carpeta de datos (por defecto `%APPDATA%\ytm-server\data`, separada de la app).
- `RUST_LOG`: nivel de log (por defecto `info`).

## Token

- Se crea en el primer arranque (64 caracteres hex) y se guarda en `token.txt` dentro de la carpeta de datos.
- Todo `/api/*` lo pide, como `Authorization: Bearer <token>` o `?token=<token>`. Sin él responde 401.
- Para cambiarlo: borrar `token.txt` y reiniciar.
- El log nunca muestra el query string de las peticiones (solo el path).

## Endpoints

Todos `GET`. Responden JSON; los errores son `{"error": "..."}` (400 entrada inválida, 401 token, 502 YouTube falló).

| Ruta | Qué hace |
|---|---|
| `/` | La PWA del Bloque 4 si está compilada; si no, la página de prueba. |
| `/test` | Página de prueba (sin token; el token va en la URL). |
| `/health` | `{"ok": true}`, sin token. |
| `/api/ping` | `{"ok": true}` si el token es correcto (la PWA lo usa para probar la clave). |
| `/api/search?q=` | `{songs, albums, artists}`: canciones, más tarjetas de álbumes y artistas. |
| `/api/album/{id}` | Álbum (`MPREb_…`) con sus canciones. |
| `/api/artist/{id}` | Artista (`UC…`): top, lanzamientos, videos, playlists, similares. |
| `/api/playlist/{id}` | Playlist (`PL…`, `RD…`, `OLAK…`; acepta `VL…`), hasta 200 canciones. |
| `/api/resolve/{videoId}` | `{mime, size, duration_ms, loudness_db, source}`. Nunca da la URL de googlevideo. |
| `/api/audio/{videoId}` | El audio, pasado por el servidor. Soporta `Range` (206, `Content-Range`), 200 sin `Range`, 416 si el rango no entra en el archivo. |

## Cómo funciona el audio

- Se resuelve como la app: reproductor visionOS (Opus en WebM o AAC en MP4), otra vez con visitor data nueva si falla, y como último intento iOS Producer (AAC).
- La URL resuelta se guarda en memoria 4 horas por canción (máximo 500).
- Los bytes se piden a googlevideo en tramos de 1 MB con `&range=a-b` y el User-Agent del cliente que resolvió, y se mandan al navegador a medida que llegan (no se guarda el archivo entero).
- Si googlevideo responde 403 (URL vencida), se descarta, se resuelve de nuevo una vez y se reintenta.

## Límites

- Sin sesión: lo que exige cuenta (Premium, algunas canciones con restricción de edad, biblioteca) falla con 502.
- Sin HTTPS ni acceso desde el celular todavía: solo escucha en `127.0.0.1`.
- `audio/webm` (Opus) anda en Chrome/Firefox/Edge; Safari de iPhone puede no reproducirlo.
- La página de prueba es solo para validar: no es la app del celu.

Lo pospuesto está en [BACKLOG.md](BACKLOG.md).
