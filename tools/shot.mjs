// Prueba de humo con capturas: abre dist/ en un navegador sin ventana, con tamaño de móvil,
// lanza cada hechizo con el reloj a mano (?capture) y comprueba que las piezas se mueven.
// Uso: npm run build && npm run shot      (CHROME=/ruta/al/navegador para elegir otro)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'shots');
fs.mkdirSync(out, { recursive: true });

const CHROME = process.env.CHROME || [
  '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('No encuentro un Chromium: pon CHROME=/ruta'); process.exit(2); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});
const errors = [], checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FALLA'} ${name} ${detail}`); };

async function open(query, viewport) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + query, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 60000 });
  return page;
}
const lab = (page, fn, ...a) => page.evaluate(([fn, a]) => window.lab[fn](...a), [fn, a]);
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png'), timeout: 120000 });

const page = await open('?capture', { width: 844, height: 390 });

// 1. La aldea se tiene en pie sola: despertar todo y dejar pasar 5 s.
await lab(page, 'wakeAll'); await lab(page, 'step', 1 / 60, 300);
let s = await lab(page, 'state');
check('la aldea aguanta 5 s despierta sin moverse', s.maxDisp < 0.15 && s.moved === 0, `(desplazamiento máx ${s.maxDisp} m, ${s.pieces} piezas)`);
check('tras asentarse, todo vuelve a dormir', s.awake === 0, `(${s.awake} despiertas)`);
check('los 22 árboles están en pie', s.treesStanding === 22, `(${s.treesStanding})`);
await lab(page, 'reset'); await lab(page, 'step');
await shot(page, '01-inicio');

// 2. Coste de la física y la lógica por paso, sin dibujar (el dibujo aquí va por software y no dice nada).
const cost = async (n) => page.evaluate((n) => { const t = performance.now(); window.lab.step(1 / 60, n, false); return (performance.now() - t) / n; }, n);

// 3. Fuego contra la torre.
await lab(page, 'look', 0.405, 0.12); await lab(page, 'select', 0);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 70); await shot(page, '02-fuego-cargando');
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 50); await shot(page, '03-fuego-explosion');
await lab(page, 'step', 1 / 60, 60); await shot(page, '04-fuego-despues');
s = await lab(page, 'state');
check('el fuego derriba piezas de la torre', s.moved >= 15, `(${s.moved} movidas, ${s.awake} despiertas)`);
await lab(page, 'reset'); await lab(page, 'step');
const before = 0;

// 4. Singularidad sobre la casa.
await lab(page, 'move', 9, 0, 6); await lab(page, 'look', 0, 0.1); await lab(page, 'select', 1);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 150); await shot(page, '05-singularidad');
const msBusy = await cost(60);
s = await lab(page, 'state');
check('la singularidad levanta la casa', s.moved - before >= 30, `(${s.moved - before} piezas más, ${s.awake} despiertas)`);
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 45); await shot(page, '06-singularidad-soltada');

// 5. Viento contra las cajas.
await lab(page, 'step', 1 / 60, 30); await lab(page, 'reset'); await lab(page, 'step');
let m0 = 0;
await lab(page, 'move', 3.5, 0, 7); await lab(page, 'look', 0, -0.08); await lab(page, 'select', 2);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'release'); await lab(page, 'step', 1 / 60, 30);
await shot(page, '07-viento');
await lab(page, 'step', 1 / 60, 60);
s = await lab(page, 'state');
check('el viento se lleva las cajas', s.moved - m0 >= 6, `(${s.moved - m0} piezas más)`);

// 6. Rayo contra el muro.
await lab(page, 'reset'); await lab(page, 'step');
await lab(page, 'move', 0, 0, -7); await lab(page, 'look', 0, -0.06); await lab(page, 'select', 3);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'release'); await lab(page, 'step', 1 / 60, 4);
await shot(page, '08-rayo');
await lab(page, 'step', 1 / 60, 80);
s = await lab(page, 'state');
check('el rayo rompe el muro', s.moved - m0 >= 3, `(${s.moved - m0} piezas más)`);
// 6b. Corte: un trazo en diagonal contra la torre y otro ancho y horizontal contra el muro.
await lab(page, 'reset'); await lab(page, 'step');
await lab(page, 'move', 0, 0, 12); await lab(page, 'look', 0.405, 0.1); await lab(page, 'select', 4);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'gesture', 160, -110); await lab(page, 'step', 1 / 60, 2);
await shot(page, '08b-corte-trazo');
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 14); await shot(page, '08c-corte-onda');
await lab(page, 'step', 1 / 60, 50); await shot(page, '08d-corte-despues');
s = await lab(page, 'state');
check('el corte en diagonal parte la torre', s.moved >= 10 && s.cutsHit >= 10, `(${s.moved} movidas, ${s.cutsHit} tocadas por el filo)`);
const narrow = s.cutsHit;
await lab(page, 'reset'); await lab(page, 'step');
await lab(page, 'move', 0, 0, -7); await lab(page, 'look', 0, -0.03);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'gesture', 420, 0); await lab(page, 'step', 1 / 60, 2);
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 70);
s = await lab(page, 'state');
check('un trazo ancho y horizontal siega el muro a lo largo', s.cutsHit - narrow >= 8, `(${s.cutsHit - narrow} tocadas, ${s.moved} movidas)`);
const wide = s.cutsHit;
await lab(page, 'reset'); await lab(page, 'step');
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'gesture', 0, 30); await lab(page, 'step', 1 / 60, 2);
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 70);
s = await lab(page, 'state');
check('un trazo corto y vertical toca menos piezas que el ancho', s.cutsHit - wide > 0 && s.cutsHit - wide < wide - narrow, `(${s.cutsHit - wide} frente a ${wide - narrow})`);

// 6c. Árboles: el corte tala (cae entero), el fuego cargado lo hace pedazos, el rayo lo tala.
const trees = await lab(page, 'trees');
const near = trees.map((t) => ({ ...t, d: Math.hypot(t.x, t.z - 12) })).sort((a, b) => a.d - b.d);
const T = near[0], T2 = near[1];
await lab(page, 'reset'); await lab(page, 'step');
await lab(page, 'move', T.x, 0, T.z + 9); await lab(page, 'look', 0, 0.02); await lab(page, 'step', 1 / 60, 3);
await shot(page, '08e-arbol-en-pie');
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 2); await lab(page, 'gesture', 300, 0); await lab(page, 'step', 1 / 60, 2);
await lab(page, 'release'); await lab(page, 'step', 1 / 60, 50); await shot(page, '08f-arbol-talado');
await lab(page, 'step', 1 / 60, 120);
s = await lab(page, 'state');
check('el corte tala el árbol sin hacerlo pedazos', s.treesFelled >= 1 && s.treesShattered === 0, `(${s.treesFelled} talados, ${s.treesShattered} en pedazos, ${s.treesStanding} en pie)`);
await lab(page, 'move', T2.x, 0, T2.z + 10); await lab(page, 'look', 0, 0.12); await lab(page, 'select', 0);
await lab(page, 'press'); await lab(page, 'step', 1 / 60, 90); await lab(page, 'release'); await lab(page, 'step', 1 / 60, 26);
await shot(page, '08g-arbol-en-pedazos');
await lab(page, 'step', 1 / 60, 100);
s = await lab(page, 'state');
check('una bola de fuego cargada hace pedazos el árbol', s.treesShattered >= 1, `(${s.treesShattered} en pedazos, ${s.treesFelled} talados, ${s.pieces} piezas activas)`);
await lab(page, 'reset'); await lab(page, 'step', 1 / 60, 5);
s = await lab(page, 'state');
check('reiniciar replanta los árboles', s.treesStanding === 22 && s.moved === 0, `(${s.treesStanding} en pie, ${s.moved} movidas)`);
check('se han contado los lanzamientos', s.casts === 9, `(${s.casts})`);

// 6d. La charca y las colinas, para verlas.
await lab(page, 'move', -24, 0, 24); await lab(page, 'look', 0, -0.2); await lab(page, 'step', 1 / 60, 3); await shot(page, '08h-charca');
await lab(page, 'move', 30, 0, 20); await lab(page, 'look', -1.2, 0.02); await lab(page, 'step', 1 / 60, 3); await shot(page, '08i-colinas');

// 7. Reiniciar lo deja todo en su sitio.
await lab(page, 'reset'); await lab(page, 'step', 1 / 60, 240);
s = await lab(page, 'state');
check('reiniciar devuelve cada pieza a su sitio', s.moved === 0 && s.awake === 0, `(${s.moved} movidas, ${s.awake} despiertas, máx ${s.maxDisp} m)`);
const msIdle = await cost(120);
console.log(`     física+lógica por paso: ${msIdle.toFixed(2)} ms en reposo, ${msBusy.toFixed(2)} ms con la casa en el aire (sin dibujo)`);
console.log(`     dibujo: ${s.calls} llamadas, ${s.triangles} triángulos`);

// 8. Cómo se ve con los mandos, apaisado y en vertical.
const hud = await open('', { width: 844, height: 390 });
await hud.waitForTimeout(1500); await shot(hud, '09-titulo');
await hud.touchscreen.tap(422, 200); await hud.waitForTimeout(1200); await shot(hud, '10-mandos-apaisado');
const tall = await open('', { width: 390, height: 844 });
await tall.touchscreen.tap(195, 400); await tall.waitForTimeout(1200); await shot(tall, '11-mandos-vertical');

check('sin errores en la consola', errors.length === 0, errors.length ? '\n     ' + errors.slice(0, 5).join('\n     ') : '');
await browser.close(); server.close();
const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} comprobaciones pasan. Capturas en shots/`);
process.exit(failed ? 1 : 0);
