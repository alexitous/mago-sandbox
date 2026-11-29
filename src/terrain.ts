/** El relieve, como función pura: lo usan el dibujo, la física, la hierba, los árboles y las pruebas. */
export const CENTER_Z = -8, HALF = 140, SEGS = 140;
export const POND = { x: -24, z: 10, r: 7.5, level: -0.35 };

/** Sitios que deben quedar llanos y despejados: [x, z]. Edificios, cajas y el punto de salida. */
export const KEEP_OUT: [number, number][] = [[-9, -9], [9, -10], [0, -17], [0, -32], [3.5, -1], [0, 12]];

/** Los caminos de tierra, por tramos [x1, z1, x2, z2]. */
export const PATH: [number, number, number, number][] = [
  [0, 17, 0.5, 2], [0.5, 2, -1, -8], [-1, -8, -6.2, -9], [-1, -8, 5.2, -10], [-1, -8, -5.8, -16.5], [-5.8, -16.5, 0, -26],
];

/** Escalón suave entre a y b (vale también con a > b). */
export function ss(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function height(x: number, z: number): number {
  const dz = z - CENTER_Z, r = Math.hypot(x, dz);
  // colinas alrededor del prado
  const s = ss(48, 120, r);
  let h = s * (6 + 5 * Math.sin(x * 0.05 + 1) * Math.cos(z * 0.045) + 3 * Math.sin(x * 0.11 + z * 0.07));
  // ondulación suave del prado, que se apaga junto a lo construido
  let mask = 1;
  for (const [kx, kz] of KEEP_OUT) mask = Math.min(mask, ss(9, 16, Math.hypot(x - kx, z - kz)));
  h += 0.3 * mask * Math.sin(x * 0.33 + Math.sin(z * 0.2) * 1.3) * Math.cos(z * 0.29 + 0.7);
  // el borde del mundo baja hasta el llano de fondo
  h = -2.5 + (h + 2.5) * ss(138, 116, Math.max(Math.abs(x), Math.abs(dz)));
  // la charca
  h -= 1.3 * ss(POND.r, 3, Math.hypot(x - POND.x, z - POND.z));
  return h;
}

export function pathDistance(x: number, z: number): number {
  let best = Infinity;
  for (const [ax, az, bx, bz] of PATH) {
    const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return best;
}

export interface Grid { positions: Float32Array; indices: Uint32Array; }

/** La malla del suelo (celdas de 2 m): la misma para dibujar y para chocar. */
export function terrainGrid(): Grid {
  const n = SEGS + 1, cell = (HALF * 2) / SEGS;
  const positions = new Float32Array(n * n * 3), indices = new Uint32Array(SEGS * SEGS * 6);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -HALF + i * cell, z = CENTER_Z - HALF + j * cell, o = (j * n + i) * 3;
    positions[o] = x; positions[o + 1] = height(x, z); positions[o + 2] = z;
  }
  let k = 0;
  for (let j = 0; j < SEGS; j++) for (let i = 0; i < SEGS; i++) {
    const a = j * n + i, b = a + n, c = a + 1, d = b + 1;
    indices[k++] = a; indices[k++] = b; indices[k++] = c; indices[k++] = c; indices[k++] = b; indices[k++] = d;
  }
  return { positions, indices };
}
