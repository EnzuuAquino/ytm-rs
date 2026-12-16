# Backlog

Ideas pospuestas, por bloque.

## Del Bloque 3 (`ytm-server`)

- Acceso desde el celular: escuchar en la red local o por un túnel, con HTTPS (la PWA lo necesita).
- CORS: hoy no hace falta (la página sale del mismo servidor); hará falta si la PWA se sirve desde otro origen.
- Elegir AAC (`Want::Aac`) para Safari/iOS, que puede no reproducir Opus en WebM (p. ej. `?format=aac`).
- Paginación: más resultados de búsqueda (`search_more`), playlists de más de 200 canciones, más lanzamientos de un artista.
- Si un tramo intermedio falla, el audio se corta: el navegador vuelve a pedir con `Range`, pero se podría reintentar dentro del servidor.
- Límite de peticiones por segundo y de descargas simultáneas.
- Caché de miniaturas y de páginas (álbumes, artistas) en disco.
- Iniciar sesión (cuenta propia) para canciones que la exigen, con la bóveda de `ytm-core`.
- Letras, radio/mix, cola y "siguiente" en el servidor.
- Servicio de Windows o arranque automático.
