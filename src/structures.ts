import { mulberry32 } from './rng';

/** Una pieza suelta de un edificio: una caja con su sitio, tamaño (semiejes), giro y material. */
export interface PieceSpec {
  x: number; y: number; z: number;
  hx: number; hy: number; hz: number;
  yaw: number;
  color: number;
  density: number;
}

/** Tope de piezas con física. En móvil es lo que más cuesta: no subirlo sin medir. */
export const PIECE_BUDGET = 450;

const STONE = [0x9a958c, 0x8d887f, 0xa7a297, 0x858076, 0x9f9a8e];
const BRICK = [0xb5694a, 0xa85d42, 0xc07555, 0x9c5740];
const WOOD = [0x7a5230, 0x6b4728, 0x86603a];
const ROOF = [0x5d3a2a, 0x6a4230, 0x523325];

type Rng = () => number;
const pick = (rng: Rng, a: number[]) => a[Math.floor(rng() * a.length)];

function row(out: PieceSpec[], rng: Rng, axis: 'x' | 'z', cx: number, y: number, cz: number,
             len: number, brickLen: number, h: number, t: number, pal: number[], density: number) {
  const n = Math.max(1, Math.round(len / brickLen));
  const l = len / n;
  for (let i = 0; i < n; i++) {
    const o = -len / 2 + l * (i + 0.5);
    out.push({
      x: axis === 'x' ? cx + o : cx, y, z: axis === 'z' ? cz + o : cz,
      hx: axis === 'x' ? l / 2 : t / 2, hy: h / 2, hz: axis === 'z' ? l / 2 : t / 2,
      yaw: 0, color: pick(rng, pal), density,
    });
  }
}

/** Cuatro paredes huecas, hiladas alternas trabadas en las esquinas. */
function hollowBox(out: PieceSpec[], rng: Rng, cx: number, cz: number, W: number, D: number, layers: number,
                   brickLen: number, h: number, t: number, pal: number[], density: number): number {
  for (let i = 0; i < layers; i++) {
    const y = h * (i + 0.5);
    const even = i % 2 === 0;
    const lx = even ? W : W - 2 * t;
    const lz = even ? D - 2 * t : D;
    row(out, rng, 'x', cx, y, cz - (D - t) / 2, lx, brickLen, h, t, pal, density);
    row(out, rng, 'x', cx, y, cz + (D - t) / 2, lx, brickLen, h, t, pal, density);
    row(out, rng, 'z', cx - (W - t) / 2, y, cz, lz, brickLen, h, t, pal, density);
    row(out, rng, 'z', cx + (W - t) / 2, y, cz, lz, brickLen, h, t, pal, density);
  }
  return layers * h;
}

function tower(out: PieceSpec[], rng: Rng, cx: number, cz: number) {
  const W = 4, t = 0.5, h = 0.5;
  const top = hollowBox(out, rng, cx, cz, W, W, 12, 1, h, t, STONE, 2.2);
  // almenas: un bloque sí y otro no
  for (let i = 0; i < 4; i++) {
    const o = -W / 2 + 0.5 + i;
    if (i % 2 === 0) {
      for (const s of [-1, 1]) {
        out.push({ x: cx + o, y: top + 0.25, z: cz + s * (W - t) / 2, hx: 0.5, hy: 0.25, hz: t / 2, yaw: 0, color: pick(rng, STONE), density: 2.2 });
        out.push({ x: cx + s * (W - t) / 2, y: top + 0.25, z: cz + (i === 0 ? -0.75 : 0.75), hx: t / 2, hy: 0.25, hz: 0.4, yaw: 0, color: pick(rng, STONE), density: 2.2 });
      }
    }
  }
}

function cottage(out: PieceSpec[], rng: Rng, cx: number, cz: number) {
  const W = 6, D = 4.5, t = 0.5, h = 0.5;
  const top = hollowBox(out, rng, cx, cz, W, D, 6, 1, h, t, BRICK, 1.6);
  // tejado: tablones de pared a pared y una cumbrera encima
  const n = 8, pw = W / n;
  for (let i = 0; i < n; i++) {
    out.push({ x: cx - W / 2 + pw * (i + 0.5), y: top + 0.1, z: cz, hx: pw / 2 - 0.01, hy: 0.1, hz: D / 2 + 0.3, yaw: 0, color: pick(rng, ROOF), density: 0.7 });
  }
  for (let i = 0; i < 3; i++) {
    out.push({ x: cx - 2 + i * 2, y: top + 0.35, z: cz, hx: 0.98, hy: 0.15, hz: D / 2 - 0.6, yaw: 0, color: pick(rng, ROOF), density: 0.7 });
  }
  out.push({ x: cx, y: top + 0.65, z: cz, hx: 2.6, hy: 0.15, hz: 0.7, yaw: 0, color: pick(rng, ROOF), density: 0.7 });
}

function stoneCircle(out: PieceSpec[], rng: Rng, cx: number, cz: number) {
  const R = 5, N = 8;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * R, y: 1.4, z: cz + Math.sin(a) * R, hx: 0.55, hy: 1.4, hz: 0.55, yaw: -a, color: pick(rng, STONE), density: 2.4 });
  }
  for (let i = 0; i < N; i += 2) {
    const a = ((i + 0.5) / N) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * R * Math.cos(Math.PI / N), y: 2.8 + 0.3, z: cz + Math.sin(a) * R * Math.cos(Math.PI / N),
      hx: 2.45, hy: 0.3, hz: 0.5, yaw: Math.PI / 2 - a, color: pick(rng, STONE), density: 2.4 });
  }
}

function wall(out: PieceSpec[], rng: Rng, cx: number, cz: number, len: number, layers: number) {
  const h = 0.5, t = 0.6, L = 1;
  for (let i = 0; i < layers; i++) {
    const y = h * (i + 0.5);
    if (i % 2 === 0) {
      row(out, rng, 'x', cx, y, cz, len, L, h, t, STONE, 2.2);
    } else {
      // hilada desplazada medio ladrillo, con medios en las puntas
      row(out, rng, 'x', cx, y, cz, len - L, L, h, t, STONE, 2.2);
      for (const s of [-1, 1]) out.push({ x: cx + s * (len / 2 - L / 4), y, z: cz, hx: L / 4, hy: h / 2, hz: t / 2, yaw: 0, color: pick(rng, STONE), density: 2.2 });
    }
  }
}

function crates(out: PieceSpec[], rng: Rng, cx: number, cz: number) {
  const s = 0.8;
  for (let lvl = 0; lvl < 3; lvl++) {
    const n = 3 - lvl;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      out.push({ x: cx + (i - (n - 1) / 2) * s, y: s / 2 + lvl * s, z: cz + (j - (n - 1) / 2) * s,
        hx: s / 2 - 0.01, hy: s / 2, hz: s / 2 - 0.01, yaw: 0, color: pick(rng, WOOD), density: 0.5 });
    }
  }
}

/** La aldea entera, siempre igual: el jugador nace en (0, 0, 12) mirando a -Z. */
export function buildHamlet(seed = 7): PieceSpec[] {
  const rng = mulberry32(seed);
  const out: PieceSpec[] = [];
  tower(out, rng, -9, -9);
  cottage(out, rng, 9, -10);
  wall(out, rng, 0, -17, 8, 4);
  stoneCircle(out, rng, 0, -32);
  crates(out, rng, 3.5, -1);
  return out;
}
