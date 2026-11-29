import * as THREE from 'three';
import { buildHamlet } from './structures';
import { terrainGrid } from './terrain';
import { buildTrees } from './trees';
import { Physics, STEP } from './physics';
import { buildWorld } from './world';
import { Fx } from './fx';
import { Input } from './input';
import { Player } from './player';
import { Spells, SPELLS, CUT } from './spells';
import { mulberry32 } from './rng';

declare global { interface Window { lab: any; } }
declare const __BUILD__: string;

const q = new URLSearchParams(location.search);
const CAPTURE = q.has('capture');   // sin reloj: el tiempo solo avanza con window.lab.step(dt, n)
if (q.has('shot')) document.body.classList.add('shot');

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const coarse = matchMedia('(pointer: coarse)').matches || q.has('low');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.08, 800);
  const rnd = mulberry32(1234);

  const grid = terrainGrid(), trees = buildTrees();
  const physics = await Physics.create(buildHamlet(), trees, grid);
  scene.add(physics.mesh, physics.logs, physics.crowns);
  const world = buildWorld(scene, physics, coarse, grid);
  const fx = new Fx(scene, rnd);
  // un árbol que se hace pedazos suelta hojas y astillas
  physics.onShatter = (p, leaf) => { fx.burst(p, 70, 7, leaf, 1.6, 0.9, 5, 3); fx.burst(p, 25, 5, 0xb08a5a, 0.9, 0.5, 9, 2); };
  const input = new Input(canvas);
  const player = new Player(physics, camera);
  const spells = new Spells(scene, camera, physics, fx, player.body, rnd);

  // barra de hechizos
  const bar = document.getElementById('spells')!, nameEl = document.getElementById('spellname')!;
  const buttons = SPELLS.map((s, i) => {
    const b = document.createElement('button');
    b.className = 'spell'; b.textContent = s.icon; b.style.setProperty('--c', '#' + s.color.toString(16).padStart(6, '0'));
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); select(i); });
    bar.appendChild(b);
    return b;
  });
  function select(i: number) {
    spells.select(i);
    buttons.forEach((b, j) => b.classList.toggle('on', j === spells.current));
    nameEl.textContent = SPELLS[spells.current].name;
    input.drawMode = spells.current === CUT;
  }
  select(0);
  input.onSpell = select;
  input.onReset = () => physics.reset();

  const title = document.getElementById('title')!;
  document.getElementById('titlemsg')!.textContent = 'Toca para empezar';
  const start = () => {
    title.classList.add('hidden');
    if (input.touch || matchMedia('(pointer: coarse)').matches) {
      // pantalla completa y apaisado donde el navegador lo permita
      document.documentElement.requestFullscreen?.().then(() => (screen.orientation as any)?.lock?.('landscape')).catch(() => {});
    }
  };
  input.onFirst = start;
  title.addEventListener('pointerdown', () => { start(); });
  if (CAPTURE) title.classList.add('hidden');

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w > h ? 70 : 85;
    camera.updateProjectionMatrix();
    fx.setViewport(h);
  }
  window.addEventListener('resize', resize);
  resize();

  let wasHeld = false, shadows = true;
  const slashEl = document.getElementById('slash')!;
  /** La línea que se va dibujando: centrada en la mira, con el ángulo del dedo y el largo que tendrá el corte a 8 m. */
  function drawSlash() {
    const on = input.castHeld && spells.current === CUT;
    slashEl.style.display = on ? 'block' : 'none';
    if (!on) return;
    const gx = input.gestureX, gy = input.gestureY, px = Math.hypot(gx, gy);
    const perPx = (2 * 8 * Math.tan((camera.fov * Math.PI) / 360)) / window.innerHeight;
    const len = spells.cutWidth(px) / perPx;
    slashEl.style.width = len + 'px';
    slashEl.style.marginLeft = -len / 2 + 'px';
    slashEl.style.transform = `rotate(${px < 14 ? 0 : Math.atan2(gy, gx)}rad)`;
  }
  function step(dt: number) {
    input.poll();
    spells.gestureX = input.gestureX; spells.gestureY = input.gestureY; spells.viewH = window.innerHeight;
    drawSlash();
    if (input.castHeld && !wasHeld) spells.press();
    if (!input.castHeld && wasHeld) spells.release();
    wasHeld = input.castHeld;
    player.update(dt, input);
    spells.update(dt);
    physics.step();
    physics.sync();
    fx.update(dt);
    world.update(dt, camera.position);
  }
  const render = () => renderer.render(scene, camera);

  // reloj: paso fijo de 1/60; si el aparato no llega, se pierde tiempo antes que entrar en espiral
  const fpsEl = document.getElementById('fps')!;
  fpsEl.textContent = 'v' + __BUILD__;
  let last = performance.now(), acc = 0, frames = 0, fpsT = last, fps = 0, slow = 0;
  function frame(now: number) {
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    let n = 0;
    while (acc >= STEP && n < 3) { step(STEP); acc -= STEP; n++; }
    if (n === 3) acc = 0;
    render();
    frames++;
    if (now - fpsT >= 1000) {
      fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now;
      fpsEl.textContent = fps + ' fps · v' + __BUILD__;
      // si va justo, baja la resolución de dibujo (una sola vez por tramo)
      slow = fps < 40 ? slow + 1 : 0;
      if (slow >= 3) {
        slow = 0;
        if (pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.25); resize(); }
        else if (shadows) { shadows = false; world.setShadows(false); }   // lo último que se quita: las sombras
        else if (pixelRatio > 0.75) { pixelRatio = 0.75; resize(); }
      }
    }
    requestAnimationFrame(frame);
  }

  window.lab = {
    ready: true,
    step(dt = STEP, n = 1, draw = true) { for (let i = 0; i < n; i++) step(dt); if (draw) render(); },
    look(yaw: number, pitch: number) { player.yaw = yaw; player.pitch = pitch; },
    move(x: number, y: number, z: number) { player.teleport(x, y, z); },
    select, press() { input.castHeld = true; }, release() { input.castHeld = false; },
    reset() { physics.reset(); },
    /** Dibuja un trazo de (dx, dy) píxeles y lo suelta: hay que dar pasos antes y después. */
    gesture(dx: number, dy: number) { input.gestureX = dx; input.gestureY = dy; },
    wakeAll() { physics.wakeAll(); },
    trees() { return trees.map((t) => ({ x: t.x, y: t.y, z: t.z, k: t.k })); },
    state() { return { ...physics.stats(), player: player.position(), spell: SPELLS[spells.current].name, build: __BUILD__, spells: SPELLS.length, casts: spells.casts, cutsHit: spells.cutsHit, fps, pixelRatio, shadows,
      calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
  };

  if (CAPTURE) { step(STEP); render(); } else requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('titlemsg');
  if (el) el.textContent = 'No se pudo iniciar: ' + (err?.message ?? err);
});
