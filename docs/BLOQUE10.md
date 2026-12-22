# Bloque 10: playlists e Inicio personal

Propuesta aprobada por Enzo el 2026-12-22 ("Los 5 puntos").

## Checklist

- [x] Servidor: `GET /api/home` (filas y filtros de la cuenta, en español; `?params=` filtro, `?more=` más filas)
- [x] Servidor: `GET /api/playlists/for/{song}` (tus playlists y en cuáles está la canción)
- [x] Servidor: crear, agregar, quitar, mover, editar y borrar (`POST /api/playlists…`); las propias se cargan enteras
- [x] Servidor: `POST /api/plays/{song}` y `/time` (historial de YouTube)
- [x] PWA: agregar a playlist desde el menú ⋮ y el reproductor grande, con "Nueva playlist" y aviso de repetidas
- [x] PWA: crear desde Biblioteca; editar nombre, descripción y privacidad; borrar con confirmación
- [x] PWA: modo Editar (quitar y arrastrar)
- [x] PWA: Inicio personal con filtros y más filas al bajar; buscador arriba
- [x] PWA: interruptor del historial en Biblioteca (apagado por defecto)
- [x] Pruebas: `cargo test`/`clippy`, `npm test`, build, prueba con servidor simulado
- [ ] Instalar en la PC (pasar a `main`, después a la rama del bloque)
- [ ] Enzo: prueba en el celu con una playlist de prueba
- [ ] PR y merge (con OK de Enzo)

## Cómo se usa

- **Inicio**: es la pantalla principal. Los filtros de arriba se prenden y apagan tocándolos; al bajar aparecen más filas.
- **Agregar a playlist**: menú ⋮ de una canción, álbum o playlist, o el botón de lista en el reproductor grande.
- **Crear**: Biblioteca → "+ Nueva playlist", o "Nueva playlist" al agregar una canción. Se crea privada.
- **Editar**: abrí una playlist tuya → "Editar": nombre, descripción, quién la ve, quitar (✕), arrastrar (=) y borrar.
- **Historial**: Biblioteca → "Mandar lo que escucho a mi historial". Apagado hasta prenderlo; se guarda en cada dispositivo.

## Detalles

- Cada cambio se manda enseguida a YouTube Music, de a uno y en orden. Si uno falla, la app avisa y vuelve a cargar la playlist.
- Las playlists propias se cargan enteras (hasta 5000 canciones); las de otros y "Me gusta" siguen en 200.
- Si una playlist tiene un orden automático no se puede arrastrar: hay que elegir "Orden manual" en YouTube Music.
- Las filas de Inicio se piden en español (`es-419`, Argentina); el resto de las respuestas sigue como antes.
- El Inicio queda en memoria 10 minutos, así volver atrás es instantáneo.
- Historial: `ytm-server/src/plays.rs` avisa a YouTube al empezar la canción y manda los tramos escuchados (10, 20, 30 s y después cada 40 s,
  o lo que diga YouTube). Los saltos no cuentan como escuchado. Las cookies y URLs quedan en la PC.
- En `ytm-core` se agregó: Inicio en un idioma dado, la lista de playlists donde puede ir una canción y la privacidad de una playlist.
- Probado en la nube con un servidor simulado (Playwright, Pixel 7). Las llamadas reales a YouTube Music se prueban recién con la cuenta de Enzo.
