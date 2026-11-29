import { describe, expect, it } from 'vitest';
import { buildHamlet, PIECE_BUDGET } from '../src/structures';

describe('aldea', () => {
  const pieces = buildHamlet();

  it('cabe en el presupuesto de piezas del móvil', () => {
    expect(pieces.length).toBeGreaterThan(200);
    expect(pieces.length).toBeLessThanOrEqual(PIECE_BUDGET);
  });

  it('es siempre la misma', () => {
    expect(buildHamlet()).toEqual(pieces);
  });

  it('ninguna pieza nace hundida en el suelo ni con tamaño nulo', () => {
    for (const p of pieces) {
      expect(p.y - p.hy).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.min(p.hx, p.hy, p.hz)).toBeGreaterThan(0.05);
    }
  });

  it('las piezas sin giro no se solapan (dejarían el edificio temblando)', () => {
    const flat = pieces.filter((p) => p.yaw === 0);
    const eps = 1e-3;
    let overlaps = 0;
    for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length; j++) {
      const a = flat[i], b = flat[j];
      if (Math.abs(a.x - b.x) < a.hx + b.hx - eps && Math.abs(a.y - b.y) < a.hy + b.hy - eps && Math.abs(a.z - b.z) < a.hz + b.hz - eps) overlaps++;
    }
    expect(overlaps).toBe(0);
  });
});
