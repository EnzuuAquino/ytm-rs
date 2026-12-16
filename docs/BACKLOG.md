# Backlog

Ideas pospuestas, por bloque.

## Del Bloque 3 (`ytm-server`)

- CORS: hoy no hace falta (la página sale del mismo servidor); hará falta si la PWA se sirve desde otro origen.
- Elegir AAC (`Want::Aac`) para Safari/iOS, que puede no reproducir Opus en WebM (p. ej. `?format=aac`).
- Paginación: más resultados de búsqueda (`search_more`), playlists de más de 200 canciones, más lanzamientos de un artista.
- Si un tramo intermedio falla, el audio se corta: el navegador vuelve a pedir con `Range`, pero se podría reintentar dentro del servidor.
- Límite de peticiones por segundo y de descargas simultáneas.
- Caché de miniaturas y de páginas (álbumes, artistas) en disco.
- Iniciar sesión (cuenta propia) para canciones que la exigen, con la bóveda de `ytm-core`.
- Letras, radio/mix, cola y "siguiente" en el servidor.
- Servicio de Windows o arranque automático.

## Del Bloque 4 (PWA)

- Guardar la cola y la posición al cerrar (Bloque 6), shuffle, repeat, radio al terminar la lista.
- Reintentar la canción si se corta la red, en vez de quedar en error.
- Paginación en la interfaz (más resultados, más lanzamientos).
- Playlists propias y biblioteca (necesitan login).
- Pantalla de inicio con recomendaciones (home de YouTube Music).
- Probar en iPhone y elegir AAC ahí.
