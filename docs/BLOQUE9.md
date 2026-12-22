# Bloque 9: login con Google

Propuesta aprobada por Enzo el 2026-12-21 ("Los 5 puntos").

## Checklist

- [x] Servidor: `POST /api/account/login` abre la ventana de Google de la app de escritorio (`ytm-rs.exe --login`) en la pantalla de la PC y guarda la sesión
- [x] Servidor: sesión en el Administrador de credenciales de Windows (bóveda de `ytm-core`, aparte de la del escritorio)
- [x] Servidor: refrescar cookies cada 10 min; si Google cerró la sesión (2 chequeos a 1 min), se borra y la app lo avisa
- [x] Servidor: `POST /api/account/logout`, `GET /api/account` (nombre, foto, Premium, estado del login)
- [x] Servidor: `GET /api/library` (playlists, álbumes, artistas), `GET /api/history`, playlists privadas y "Me gusta" (`LM`) con la cuenta
- [x] Servidor: `GET/POST /api/like/{id}`
- [x] Servidor: `?quality=max` = Premium (itag 774/141 por el reproductor web firmado, con el solver EJS); sin Premium cae a Alta
- [x] PWA: botón Biblioteca arriba; pantalla para conectar la cuenta (espera mientras la ventana está abierta en la PC)
- [x] PWA: Biblioteca (Me gusta, playlists, álbumes, artistas, escuchado recientemente) y cerrar sesión
- [x] PWA: corazón en el reproductor grande; "Agregar a Me gusta" en el menú ⋮
- [x] PWA: con Premium se escucha en `max`; descargas con calidad "Máxima"
- [x] Pruebas: `cargo test`/`clippy` de ytm-server, `npm test`, build, prueba con servidor simulado (Playwright, Pixel 7)
- [x] Instalar en la PC (detener servidor, compilar `ytm-rs` y `ytm-server`, `npm run build`, arrancar)
- [x] Enzo: conectar la cuenta en la PC (2026-12-22: biblioteca y Me gusta visibles por Tailscale)
- [x] Enzo: en el celu se ven la biblioteca y los Me gusta (2026-12-22)
- [ ] Sin confirmar: corazón del reproductor, Cerrar sesión, sesión después de reiniciar la PC
- [ ] Sin probar con cuenta real: calidad Máxima (Enzo no tiene Premium)
- [x] Commit final, PR y merge (OK de Enzo 2026-12-22)

## Cómo se usa

1. En la PC abrí la app (o en el celu, estando al lado de la PC) → botón **Biblioteca** (arriba) →
   **Conectar cuenta de Google**.
2. En la pantalla de la PC se abre la ventana de Google: iniciá sesión. Al terminar se cierra sola.
3. La app muestra tu nombre y la biblioteca. Desde ahí, el celu usa la sesión guardada en la PC,
   también con datos.

El inicio de sesión no se puede hacer desde el celu: Google no deja iniciar sesión dentro de otra
app web, y el método "con código" de las teles lo bloqueó en 2024.

## Detalles

- La ventana es la de la app de escritorio: `ytm-server` busca `ytm-rs.exe` en su misma carpeta
  (`F:\ytm-rs-target\release\`), o donde diga `YTM_LOGIN_EXE`. Por eso hay que compilar los dos.
- Las cookies quedan en el Administrador de credenciales de Windows ("ytm-rs", entrada
  `google session (<carpeta de datos del servidor>)`), cifradas para tu usuario. Nunca van al celu.
  El perfil temporal de la ventana (`login-profile` en la carpeta de datos) se borra al terminar.
- Cerrar sesión borra la sesión de la PC. Google la da por terminada sola con el tiempo; para
  cerrarla del todo, "Cerrar sesión en todos los dispositivos" en tu cuenta de Google.
- Lo que escuchás en la PWA **no** se manda al historial de YouTube.
- Premium se revisa al conectar y cada 6 h. Con Premium el reproductor pide `quality=max`; si el
  reproductor web falla con una canción, se escucha como siempre (Alta).

## Seguridad

Quien tenga el token del servidor puede usar tu cuenta a través de él. El servidor sigue
escuchando solo en la PC y por Tailscale: no compartas el link con token.

## Fuera de este bloque

Ver `BACKLOG.md` (Bloque 9).
