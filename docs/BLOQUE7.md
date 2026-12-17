# Bloque 7: descargas para escuchar sin conexión

Las canciones se bajan **al celu** (almacenamiento de la PWA en Chrome, IndexedDB), no a la
PC. Una vez bajadas suenan sin internet, sin Tailscale y con la PC apagada.

## Descargar

- **Álbumes y playlists:** botón **Descargar** al lado de Reproducir / Aleatorio. Muestra
  **Bajando 3/12** mientras baja y **Descargado** al terminar. Si después bajaste solo
  algunas, dice **Descargar el resto (N)**.
- **Una canción:** menú **⋮** → **Descargar**. Si ya está: **Quitar descarga**; si está
  bajando: **Cancelar descarga**.
- El **⋮** de un álbum o playlist tiene **Descargar (N canciones)** y **Quitar descargas**.
- Las canciones bajadas tienen un ✓ violeta al lado de la duración (también en la cola);
  las que bajan muestran el %; las que fallaron, un **!** rojo.

## Calidad

Se elige en **Descargas** y vale para las próximas (lo ya bajado no cambia). Por defecto
**Normal**.

| Calidad | Formato | Aprox. por minuto | Canción de 4 min |
| --- | --- | --- | --- |
| Ahorro | Opus 50-70 kbps (itag 250/249, o AAC 48 kbps) | 0,5 MB | 2 MB |
| Normal | AAC 128 kbps (itag 140) | 1 MB | 4 MB |
| Alta | Opus 130-160 kbps (itag 251) | 1,2 MB | 5 MB |

"Máxima" no aparece: sin Premium sería igual a Alta. Vuelve cuando se haga el login.
Si una canción no tiene el formato pedido, el servidor da el más parecido que haya.

El botón **Alta / Ahorro** de arriba sigue siendo solo para escuchar por internet.

## Cómo baja

- De a **2 canciones** a la vez, en pedazos de 1 MB (`Range` a `/api/audio/ID?quality=`).
- Si se corta la conexión espera a que vuelva y sigue desde el último pedazo. Si el
  servidor falla reintenta 4 veces (2, 5, 10 y 20 s) y después queda **Error** con
  **Reintentar**.
- **Solo mientras la app está abierta.** Si la cerrás, al abrirla sigue donde quedó.
  Android puede frenar la app en segundo plano: para bajar mucho, dejala abierta.
- Con la primera descarga se le pide a Chrome **almacenamiento persistente**, para que
  Android no borre las descargas cuando le falta espacio.
- Si el teléfono se queda sin lugar, todo se frena con "No queda espacio en el teléfono":
  borrá algo y tocá **Reintentar**.
- Las portadas se bajan por el servidor (`/api/thumb?url=`, solo imágenes de YouTube) y
  se guardan con la canción.

## Pantalla Descargas

Ícono ⬇ arriba a la derecha (con un número mientras baja algo).

- Cuántas canciones, cuánto ocupan y cuánto lugar le queda a la app.
- Calidad de las próximas descargas.
- **Bajando:** en espera, bajando (% y MB), error (con reintentar), ✕ para cancelar,
  **Reintentar** y **Cancelar todo**.
- **Reproducir todo** y **Aleatorio** con lo descargado.
- **Álbumes y playlists** (tocar abre el álbum; 🗑 lo borra) y **Canciones** (con ⋮).
- **Borrar todas las descargas** (hay que tocar dos veces).

## Sin conexión (modo avión)

- La app abre igual (el service worker guarda la app desde el Bloque 4; si la PC no contesta
  en 3 s, por ejemplo con Tailscale prendido y sin señal, abre la copia guardada). Arriba aparece
  el ícono de "sin conexión" en rojo.
- Lo que no está bajado se ve gris; al tocarlo avisa que no está descargado. Siguiente / anterior y el final
  de cada canción saltan a la próxima descargada.
- Un álbum o playlist descargado se abre igual y muestra sus canciones bajadas.
- Las portadas de lo bajado se ven (el service worker las saca de lo guardado).
- **Con conexión**, una canción bajada también suena desde el celu: no gasta datos.

## Servidor (`ytm-server`)

- `/api/audio` y `/api/resolve` aceptan `?quality=normal` (AAC 128 kbps), además de
  `low` y la alta por defecto.
- Nuevo `/api/thumb?url=…`: pasa una portada de `*.googleusercontent.com`, `*.ytimg.com`
  o `*.ggpht.com` (solo HTTPS, solo imágenes, hasta 4 MB). Pide la clave como el resto.

## Pruebas hechas en la nube

- `cargo clippy -p ytm-server --all-targets -D warnings` y `cargo test -p ytm-server`.
- `npm test` (cola + rangos, portadas, tamaños) y `npm run build`.
- Prueba con Playwright contra un servidor simulado: bajar un álbum (6 pedidos de 1 MB en
  Normal), volver a bajar una en Ahorro con 2 fallas del servidor en el medio, abrir la
  app en modo avión, ver el álbum y reproducir desde el celu con portada, y borrar todo.
  **No se probó con YouTube real ni en el teléfono.**

## Pruebas para Enzo (en el celu)

1. Bajar un álbum en **Normal** y una canción suelta en **Ahorro** y otra en **Alta**;
   mirar en Descargas el tamaño de cada una.
2. Modo avión: abrir la app, entrar a Descargas, **Reproducir todo**; probar siguiente,
   anterior y los controles de la pantalla bloqueada.
3. Modo avión: abrir el álbum bajado; buscar algo (debe decir sin conexión).
4. Empezar a bajar un álbum, cortar el wifi a la mitad y volver a prenderlo: tiene que
   seguir solo. Cerrar la app a la mitad y abrirla: tiene que seguir.
5. Con internet, escuchar una canción bajada: suena al toque (no carga).
6. Borrar una canción, un álbum y todo: el espacio usado tiene que bajar.
