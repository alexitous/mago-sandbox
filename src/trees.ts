import { mulberry32 } from './rng';
import { height, pathDistance, KEEP_OUT, POND, CENTER_Z } from './terrain';

/** Una copa: centro relativo al pie del árbol, radios del elipsoide y giro. */
export interface Blob { x: number; y: number; z: number; w: number; h: number; rx: number; ry: number; rz: number; }
export interface TreeSpec { x: number; y: number; z: number; k: number; leaf: number; bark: number; blobs: Blob[]; }

const LEAVES = [0x3f8a3a, 0x4f9c3e, 0x62a846, 0x2f7438, 0xe09a3c, 0xd4683a];
const BARK = [0x5b4028, 0x4f3822, 0x66492e];

/** Los árboles del prado, siempre los mismos: fuera de edificios, caminos y charca. */
export function buildTrees(seed = 42, count = 22): TreeSpec[] {
  const rng = mulberry32(seed), out: TreeSpec[] = [];
  let guard = 0;
  while (out.length < count && guard++ < 4000) {
    const r = 14 + rng() * 50, t = rng() * Math.PI * 2;
    const x = Math.cos(t) * r, z = Math.sin(t) * r + CENTER_Z;
    if (KEEP_OUT.some(([kx, kz]) => Math.hypot(x - kx, z - kz) < 9.5)) continue;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 3.5) continue;
    if (pathDistance(x, z) < 3) continue;
    if (out.some((o) => Math.hypot(x - o.x, z - o.z) < 5)) continue;
    const k = 0.9 + rng() * 0.8;
    const blobs: Blob[] = [[0, 3.4, 0, 1.9, 1.5], [0.9, 4.2, 0.4, 1.4, 1.2], [-0.6, 4.7, -0.5, 1.25, 1.1]].map(([bx, by, bz, w, h]) => ({
      x: (bx + (rng() - 0.5) * 0.6) * k, y: by * k, z: (bz + (rng() - 0.5) * 0.6) * k, w: w * k, h: h * k,
      rx: rng() * 3, ry: rng() * 6, rz: rng() * 3,
    }));
    out.push({ x, y: height(x, z), z, k, leaf: LEAVES[Math.floor(rng() * LEAVES.length)], bark: BARK[Math.floor(rng() * BARK.length)], blobs });
  }
  return out;
}
