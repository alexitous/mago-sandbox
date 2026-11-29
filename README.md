# Mago Sandbox

Un sandbox de mago en primera persona para el navegador, pensado para jugar en el móvil. Cinco hechizos
(fuego, singularidad, viento, rayo y corte) y una aldea de 368 piezas con física que se rompe de verdad, en un prado con colinas, caminos, una charca y 22 árboles
que se pueden talar o hacer pedazos.
Todo está hecho por código: no hay modelos 3D ni texturas.

## Jugar

- **Móvil**: pulgar izquierdo mueve, pulgar derecho mira, ✦ lanza (mantener carga el fuego y sostiene la singularidad), ⤒ salta, ↺ reinicia.
  Con el **Corte**, mantén ✦ y desliza el dedo: el ángulo del trazo es el del corte y su largo, el ancho. Al soltar sale la onda hacia la mira.
- **Teclado y ratón**: WASD, ratón, clic para lanzar, 1-5 o la rueda cambian de hechizo, Espacio salta, R reinicia.

## Desarrollo

```
npm install
npm run dev      # servidor local, también en la red (para abrirlo desde el móvil)
npm test         # pruebas de la aldea (vitest)
npm run build    # comprueba tipos y escribe dist/
npm run shot     # prueba de humo con capturas en shots/ (necesita un Chromium; CHROME=/ruta)
```

Node 20 o posterior. `dist/` es estático y con rutas relativas: se publica tal cual (GitHub Pages lo hace en cada push a `main`).

## Cómo está hecho

| Dónde | Qué |
|---|---|
| `src/main.ts` | arranque, el reloj de paso fijo (1/60), la barra de hechizos y `window.lab` |
| `src/structures.ts` | la aldea como lista de piezas (función pura, con semilla) y el tope `PIECE_BUDGET` |
| `src/terrain.ts` | el relieve como función pura `height(x, z)`, los caminos, la charca y la malla del suelo |
| `src/trees.ts` | dónde nace cada árbol y cómo es (función pura, con semilla) |
| `src/staff.ts` | el bastón: rama retorcida, cristal y empuñadura |
| `src/physics.ts` | Rapier: sillares, árboles (tocón fijo + un cuerpo que cae entero o se parte en trozos) y su dibujo instanciado; `kick`/`spin` son la única puerta para empujar algo |
| `src/player.ts` | el mago: cápsula con el controlador de personaje de Rapier |
| `src/spells.ts` | los hechizos y el bastón |
| `src/fx.ts` | partículas (un solo `Points`), destello y rayos |
| `src/world.ts` | cielo, suelo (pintado en el sombreador), agua, hierba, flores, rocas y montes |
| `src/input.ts` | tacto, teclado y ratón |
| `tools/shot.mjs` | lanza cada hechizo sin ventana y comprueba que rompe lo que debe |

Stack: TypeScript, Three.js (WebGL 2), Rapier (WASM), Vite.

## Para agentes

- Parámetros de la dirección: `?capture` (sin reloj: el tiempo solo avanza con `window.lab.step(dt, n)`), `?shot` (oculta los mandos), `?low` (detalle de móvil en escritorio).
- `window.lab`: `step`, `look(yaw, pitch)`, `move(x, y, z)`, `select(i)`, `press()`, `release()`, `reset()`, `wakeAll()`, `state()`, y `gesture(dx, dy)` para el trazo del Corte (entre `press()` y `release()`, con pasos en medio).
- Antes de dar algo por hecho: `npm test && npm run build && npm run shot`, y mirar las capturas.
- El servidor de desarrollo no tiene GPU: `npm run shot` dibuja por software. Sirve para ver y para contar piezas, no para medir fps. El rendimiento real se mide en un móvil (contador arriba a la izquierda).
- Los hechizos empujan con `physics.kick(pieza, Δv)`, nunca con `applyImpulse` directo: ahí se decide si un árbol aguanta, cae (`UPROOT`) o se hace pedazos (`SHATTER`).
- Todo lo que se apoya en el suelo pregunta su altura a `height(x, z)`; el suelo debe seguir llano bajo la aldea (hay prueba).
- No subir `PIECE_BUDGET` ni el número de hierbas sin medir en un móvil.
- No forzar `sleep()` de las piezas justo después de recolocarlas: Rapier guarda los contactos anteriores y el edificio revienta al despertarlo.
