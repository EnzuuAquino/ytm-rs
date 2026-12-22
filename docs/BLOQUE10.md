# Bloque 10: playlists e Inicio personal

Propuesta aprobada por Enzo el 2026-12-22 ("Los 5 puntos").

## Checklist

- [x] Servidor: `GET /api/home` (filas y filtros de la cuenta, en español; `?params=` filtro, `?more=` más filas)
- [x] Servidor: `GET /api/playlists/for/{song}` (tus playlists y en cuáles está la canción)
- [x] Servidor: crear, agregar, quitar, mover, editar y borrar (`POST /api/playlists…`); las propias se cargan enteras
- [x] Servidor: `POST /api/plays/{song}` y `/time` (historial de YouTube)
- [ ] PWA: agregar a playlist desde el menú ⋮ y el reproductor grande, con "Nueva playlist" y aviso de repetidas
- [ ] PWA: crear desde Biblioteca; editar nombre, descripción y privacidad; borrar con confirmación
- [ ] PWA: modo Editar (quitar y arrastrar)
- [ ] PWA: Inicio personal con filtros y más filas al bajar; buscador arriba
- [ ] PWA: interruptor del historial en Biblioteca (apagado por defecto)
- [ ] Pruebas: `cargo test`/`clippy`, `npm test`, build, prueba con servidor simulado
- [ ] Instalar en la PC (pasar a `main`, después a la rama del bloque)
- [ ] Enzo: prueba en el celu con una playlist de prueba
- [ ] PR y merge (con OK de Enzo)
