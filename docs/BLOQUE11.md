# Bloque 11: audio avanzado

Propuesta aprobada por Enzo el 2026-12-22 ("Los 4 puntos"). Solo cambia la PWA; el servidor queda igual.

## Checklist

- [x] Volumen parejo (baja las fuertes, no sube las bajas); prendido de entrada
- [x] Volumen de las descargas ya hechas: se pide solo, de a una, con conexión
- [x] Siguiente canción preparada 30 s antes del final
- [x] Transición de 3, 6, 9 o 12 s; apagada de entrada; no entre temas seguidos de un álbum
- [x] Ecualizador mínimo a prueba (ajustes listos y medición de cortes); apagado de entrada
- [x] Pantalla "Sonido" desde el reproductor grande y Biblioteca
- [x] Pruebas: `npm test`, build y servidor simulado
- [x] Instalar en la PC (2026-12-22, rama local `bloque-11-audio`)
- [ ] Enzo: prueba en el celu, con el ecualizador 20 a 30 minutos con la pantalla bloqueada
- [ ] Según la prueba: completar el ecualizador (10 bandas a mano) o sacarlo
- [ ] PR y merge (con OK de Enzo)

## Cómo se usa

- **Sonido**: botón de controles en el reproductor grande, o Biblioteca → "Sonido". Se guarda en cada dispositivo.
- **Prueba del ecualizador**: prenderlo, elegir un ajuste, tocar "Medir de nuevo", bloquear el celu 20 a 30 minutos y mirar
  los cortes al volver.

## Detalles

- `pwa/src/player.tsx` tiene dos `<audio>`: uno suena y el otro carga la siguiente. En la transición el que sale baja y el
  que entra sube, según el tiempo de la canción nueva. Pausar, adelantar o cambiar de tema la corta.
- El volumen parejo usa `loudness_db` de `/api/resolve` y el volumen del `<audio>`, sin Web Audio. Las descargas lo guardan
  en su registro (`loudness`); a las viejas se les pide una cada 4 segundos.
- `pwa/src/eq.ts` es lo único que usa Web Audio, y no se ejecuta con el ecualizador apagado. Un `<audio>` que pasó por
  Web Audio no puede salir: al apagarlo se crean elementos nuevos y la canción sigue donde estaba.
- Los cortes se miden cada 5 segundos comparando el reloj del motor de audio con el del celu (aproximado).
- En iPhone el volumen de un `<audio>` no se puede cambiar desde la página: ahí no andarían el volumen parejo ni la transición.
