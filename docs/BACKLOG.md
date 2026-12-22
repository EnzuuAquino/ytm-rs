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
- Arrancar el servidor con la PC aunque nadie inicie sesión (servicio de Windows); hoy arranca al iniciar sesión (Bloque 5).

## Del Bloque 4 (PWA)

- Radio al terminar la lista (`ytm_core::ytm::radio` ya existe; falta un endpoint).
- Paginación en la interfaz (más resultados, más lanzamientos).
- Probar en iPhone y elegir AAC ahí.

## Del Bloque 5 (fuera de casa)

- Ahorro de datos automático: calidad baja con datos y alta con wifi (Network Information API de Chrome; con la VPN de Tailscale puede no distinguirse).
- Mostrar en la app cuántos MB se gastaron.
- Que el servidor siga el audio dentro del mismo pedido si googlevideo corta un tramo (hoy reintenta la app).
- Servidor en la nube o en una máquina siempre prendida, para no depender de la PC.

## Del Bloque 6 (cola)

- Sincronizar la cola y la posición entre dispositivos (guardarlas en el servidor).
- Radio al terminar la cola.
- Desplazar la lista sola al arrastrar cerca del borde (colas largas).
- Deshacer después de sacar una canción o limpiar la cola.
- Menú ⋮ también en las tarjetas de canciones y en el reproductor grande.

## Del Bloque 7 (descargas)

- Bajar en segundo plano con la app cerrada (Background Fetch de Chrome) o desde una app Android.
- Calidad máxima (itag 774) cuando haya login con Premium.
- Exportar lo descargado a la carpeta Música del teléfono, o bajar a la PC.
- Que las playlists descargadas se actualicen solas cuando cambian.
- Portada en la pantalla bloqueada sin conexión (hoy Chrome la pide a internet).
- Descargar solo con wifi (opción), cuando el navegador permita distinguirlo.
- Pasar las descargas ya hechas a otra calidad.

## Del Bloque 8 (letras)

- Karaoke palabra por palabra (las fuentes "rich" ya traen los tiempos; hoy se muestra por línea).
- Traducción y romanización (el escritorio tiene `translate.rs`).
- Adelantar/atrasar la letra por canción si viene desfasada.
- Letra en la pantalla bloqueada o en la barra chica.
- Activar NetEase como fuente opcional.
- Copiar o compartir la letra.

## Del Bloque 9 (cuenta de Google)

- Búsqueda con tu cuenta.
- Varias cuentas o canales de marca.
- Iniciar sesión sin ir a la PC (p. ej. pegando cookies), si alguna vez hace falta.
- Ver y quitar el Me gusta desde el menú ⋮ (hoy solo agrega; quitar, desde el reproductor).
- Más de 200 canciones en "Me gusta" y en playlists de otros (paginación).

## Del Bloque 10 (playlists e Inicio)

- Cambiar la portada de una playlist, playlists colaborativas y elegir el orden automático.
- Guardar en la biblioteca álbumes o playlists de otros, y seguir artistas.
- Desplazar la lista sola al arrastrar cerca del borde (playlists largas).
- Deshacer después de quitar una canción de una playlist.
- Que la descarga de una playlist se actualice al editarla.
- Mandar al historial lo escuchado sin conexión, al volver a tener señal.

## Del Bloque 11 (sonido)

- Subir el volumen de las canciones muy bajas (necesita Web Audio).
- Velocidad y tono, y saltear silencios.
- Transiciones según el final real del tema o con cruce de graves (el escritorio las tiene).
- Un ajuste de ecualizador por canción o por auricular.
- Temporizador para dormir.
- iPhone: volumen parejo y transiciones (Safari no deja cambiar el volumen de un `<audio>`).
