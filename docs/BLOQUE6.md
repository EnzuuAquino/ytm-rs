# Bloque 6: cola, aleatorio, repetir y retomar

Todo pasa en la PWA (`pwa/`); el servidor no cambia. Lo que se guarda queda en el celu
(`localStorage`), no en la PC: cada dispositivo tiene su propia cola.

## Cola

- Cada canción de una lista tiene un botón **⋮** con:
  - **Reproducir a continuación**: va justo después de la que suena.
  - **Agregar a la cola**: va al final.
  - **Ir al álbum** / **Ir a (artista)**.
- En álbumes y playlists, el **⋮** de arriba hace lo mismo con todas las canciones.
- Con la cola vacía, cualquiera de las dos opciones empieza a sonar.
- En el reproductor grande, bajo **A continuación**:
  - tocar una canción salta a ella;
  - **✕** la saca (la que suena no se puede sacar);
  - arrastrar la manija **═** la mueve de lugar;
  - **Limpiar** deja solo la que suena.
- La misma canción puede estar dos veces en la cola.

## Aleatorio

- Botón a la izquierda de "anterior" en el reproductor grande, y botón **Aleatorio** al
  lado de **Reproducir** en álbumes, playlists y artistas.
- Al prenderlo, la canción que suena queda primera y el resto se mezcla.
- Al apagarlo vuelve al orden de antes (sin lo que sacaste; lo que agregaste mientras
  estaba mezclado queda después de la que suena).
- Con aleatorio prendido, tocar una canción de un álbum arranca por esa y mezcla el resto.

## Repetir

Botón a la derecha de "siguiente". Cada toque pasa a: **no** → **toda la cola** →
**esta canción** (ícono con un 1) → no.

- Toda la cola: después de la última vuelve a la primera; "siguiente" y "anterior"
  también dan la vuelta.
- Esta canción: al terminar vuelve a empezar la misma. "Siguiente" igual pasa a la otra.
- Funciona igual con la pantalla bloqueada, porque lo decide la app al terminar cada canción.

## Retomar donde quedaste

Se guardan la cola, el orden de antes de mezclar, el modo de repetir, qué canción sonaba
y el segundo (cada 5 s mientras suena, al pausar y al salir de la app).

Al abrir la app aparece la barra de abajo con esa canción, **pausada** en ese segundo. No
descarga nada hasta que tocás reproducir, así que abrir la app no gasta datos. Si la cola
había terminado, empieza la última canción desde el principio.

## Código

- `pwa/src/queue.ts`: la cola como datos (agregar, sacar, mover, mezclar, repetir,
  guardar/cargar). Claves en `localStorage`: `ytml.queue` y `ytml.pos`.
- `pwa/src/player.tsx`: usa esa cola; la canción se recarga solo cuando cambia el lugar
  que suena, no cuando se edita la cola.
- `pwa/src/menu.tsx`: el menú ⋮ (hoja desde abajo) y el aviso corto ("Agregada a la cola").
- `pwa/src/nowplaying.tsx`: botones de aleatorio/repetir y la lista editable.

## Probar en la PC

```powershell
cd C:\Users\Enzu\Documents\YTM-PLAYER\ytm-rs
git fetch origin
git checkout -B bloque-6-cola origin/main
git apply ..\bloque6.patch
cd pwa
npm ci
npm run build
```

El servidor lee `pwa\dist` en cada pedido, así que no hace falta recompilarlo ni
reiniciarlo. En el celu: cerrar la app del todo y abrirla de nuevo (dos veces si sigue la
versión vieja, por el service worker).
