# Bloque 4: PWA base (`pwa/`)

La app para el celular: buscar, ver álbumes y artistas y escuchar, con controles en la
pantalla bloqueada y en la notificación. Se instala desde Chrome de Android. La sirve
`ytm-server` (Bloque 3) en `/`, desde el mismo origen que `/api`, así que no necesita CORS.

## Qué tiene

- React + TypeScript + Vite, sin otras dependencias.
- Búsqueda (canciones, álbumes, artistas), página de álbum, de playlist y de artista
  (canciones principales, lanzamientos, videos, playlists, similares).
- Reproductor: barra chica abajo y pantalla completa con portada, barra de posición,
  anterior / play-pausa / siguiente y la lista de lo que sigue.
- Cola en memoria: al tocar una canción de una lista, sigue con las demás. Se pierde al
  cerrar la app (guardarla es el Bloque 6).
- Media Session: título, artista, álbum y portada en la notificación y la pantalla
  bloqueada; play, pausa, anterior, siguiente, adelantar y atrasar desde ahí.
- Manifest e íconos propios, y un service worker que guarda solo la app (HTML, JS, CSS,
  íconos) para que abra rápido y sin red. Nunca guarda `/api` ni el audio.
- Clave (token): la primera vez abrís el link con `?token=…`; la app la guarda y la saca
  de la dirección. También se puede pegar la clave o el link entero; la app la prueba con
  `/api/ping` antes de guardarla. Si el servidor la rechaza, muestra los primeros y
  últimos 4 caracteres de lo que se mandó, y el log del servidor anota lo mismo
  (`wrong token (64 chars, abcd…wxyz)`).

## Compilar y arrancar (PC)

Requiere Node.js 20.19 o más nuevo.

```powershell
cd pwa
npm install        # la primera vez
npm run build      # escribe pwa\dist
cd ..
$env:CARGO_TARGET_DIR = "F:\ytm-rs-target"
cargo run -p ytm-server --release
```

El log muestra `app: http://127.0.0.1:8787/?token=…`. Abrilo en el navegador de la PC para
probar. La página de prueba del Bloque 3 quedó en `/test`.

- `YTM_SERVER_PWA`: carpeta de la PWA compilada (por defecto `pwa/dist` de este repo).
  Si no está compilada, `/` muestra la página de prueba.
- Los archivos de `pwa/dist/assets/` tienen hash en el nombre y se guardan un año; la
  página, el manifest y `sw.js` se revisan en cada visita, así una compilación nueva llega
  al celu al reabrir la app.

Para trabajar en la interfaz con recarga automática: `npm run dev` en `pwa/` (puerto 5173,
pasa `/api` al servidor en 8787). En ese modo no hay service worker.

## Probar en el celular con Tailscale

Android pide HTTPS para instalar la PWA y para el service worker. Tailscale da un HTTPS
válido que solo ven tus dispositivos, sin abrir puertos y sin cambiar dónde escucha el
servidor (sigue en `127.0.0.1`).

1. Instalar Tailscale en la PC (tailscale.com/download) y en el celu (Play Store), y entrar
   con la misma cuenta en los dos.
2. En la consola de Tailscale (login.tailscale.com/admin/dns): dejar MagicDNS activado y
   activar **HTTPS Certificates**.
3. Con `ytm-server` andando, en PowerShell:
   ```powershell
   tailscale serve --bg 8787
   ```
   Muestra la dirección, del estilo `https://nombre-pc.tu-red.ts.net/`. Queda activo
   aunque cierres la ventana; para sacarlo: `tailscale serve reset`.
4. En el celu, con Tailscale conectado, abrir en Chrome
   `https://nombre-pc.tu-red.ts.net/?token=<token>` (el token está en
   `%APPDATA%\ytm-server\data\token.txt`). La primera carga puede tardar unos segundos
   mientras se emite el certificado.
5. Menú de Chrome → **Agregar a la pantalla principal** → **Instalar**.

## Ojo: qué `token.txt` usa el servidor

Un programa lanzado desde la app de escritorio de Claude (por ejemplo, cuando Claude
arranca el servidor) ve una copia privada de `%APPDATA%`, en
`%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming\`. Ahí el servidor crea **otro**
`token.txt`, con otra clave. Para no confundirse: arrancar el servidor desde una
PowerShell propia, o fijar `YTM_SERVER_DATA` a una carpeta común. La clave que vale es
siempre la de la línea `app: …?token=` del arranque.

## Pruebas de aceptación

- PC: buscar, abrir álbum y artista, reproducir, adelantar con la barra.
- Celu: instalar; abrir desde el ícono (sin barra de Chrome); reproducir; bloquear la
  pantalla y usar pausa, siguiente y anterior; pasar 5 minutos en otra app sin que se corte.
- Celu sin red: la app abre (muestra error al buscar, pero no la pantalla del dinosaurio).

## Límites

- Si la PC se suspende o se apaga, no hay música. Si se corta la red, la canción se corta
  cuando se termina lo que ya bajó.
- Solo Android/Chrome probado. iPhone queda para después (Opus/WebM y segundo plano).
- Sin descargas, letras, shuffle, repeat, cola guardada ni login.

Lo pospuesto está en [BACKLOG.md](BACKLOG.md).
