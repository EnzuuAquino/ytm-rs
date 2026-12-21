# Bloque 8: letras

Las letras salen del mismo buscador que ya usaba la app de escritorio (ahora en `ytm-core`):
Better Lyrics (por el proxy del autor original de ytm-rs), Unison, LRCLib y la pestaña
"Letra" de YouTube Music. NetEase queda apagado, como en el escritorio por defecto.

## En el celu

- En el reproductor grande, el botón de **letra** (arriba a la derecha) cambia la portada por
  la letra. Queda elegido para las próximas veces.
- **Sincronizada:** la línea que se canta se ilumina y queda en el medio; tocar una línea
  salta a ese momento. Si movés la letra con el dedo, se queda quieta 4 s y después vuelve a
  seguir la canción.
- **Sin tiempos:** se muestra el texto para leer.
- Si hay más de una fuente, abajo aparecen para elegir (ej. **LRCLib** / **YouTube Music (sin
  tiempos)**). La elección se recuerda. Abajo dice de dónde salió la letra (Unison pide que se
  nombre a quien la subió, con enlace).
- **Sin letra disponible para esta canción** cuando ninguna fuente tiene.

## Datos y sin conexión

- La letra se pide **solo** cuando está abierta la pantalla de letra, o al descargar una
  canción. Son unos pocos KB.
- Queda guardada en el celu (IndexedDB `ytml-lyrics`): 14 días si se encontró, 3 días si no
  había; hasta 300 canciones, más todas las descargadas.
- **Descargadas:** al terminar de bajar una canción se baja su letra, y no vence. Las
  descargadas antes de este bloque la bajan solas la próxima vez que abras la app con conexión.
  En modo avión se ven igual.
- Sin conexión y sin letra guardada: *Sin conexión: la letra de esta canción no está guardada.*

## Servidor

- `POST /api/lyrics/{id}` con la canción (JSON, el mismo `Track` de la búsqueda). Responde
  `{"sources": [{"provider", "name", "synced", "lines": [{"start", "end", "text"}], "credit"?}]}`,
  las sincronizadas primero. Tiempos en milisegundos.
- Si la canción no trae duración, el servidor la toma del audio (sin duración, Better Lyrics
  solo encuentra letras sin tiempos).
- Caché en disco del servidor: `lyrics_cache/` en su carpeta de datos (14 días / 3 días).

## Arreglo del audio (encontrado al probar este bloque)

YouTube empezó a rechazar (403) el audio de casi todas las canciones con el identificador
anónimo de visitante que el servidor tenía guardado; con datos limpios andaba. Ahora, si la
URL del audio es rechazada dos veces, el servidor pide un identificador nuevo y reintenta,
hasta 3 veces (`ytm-server/src/audio.rs`, `FRESH_VISITORS`).

## Cambios en el código

- `src/lyrics.rs` y `src/lyrics_cache.rs` pasaron a `ytm-core` (con su prueba en `testdata/`).
  El desafío Turnstile (solo con `YTM_LYRICS_DIRECT=1`) queda en la app de escritorio y se le
  pasa al cliente como `Challenge`; el servidor no lo usa.
- `ytm-server/src/lyrics.rs`: el endpoint.
- PWA: `lyricscore.ts` (lógica pura, `npm test`), `lyrics.ts` (pedir y guardar),
  `lyricsui.tsx` (pantalla); `downloads.ts` guarda la letra al descargar.

## Fuera de este bloque

Karaoke palabra por palabra, traducción, romanización, ajustar el desfase y letra en la
pantalla bloqueada: ver `BACKLOG.md`.
