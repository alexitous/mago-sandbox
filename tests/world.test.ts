import { describe, expect, it } from 'vitest';
import { buildHamlet } from '../src/structures';
import { height, pathDistance, terrainGrid, POND, SEGS } from '../src/terrain';
import { buildTrees } from '../src/trees';

describe('relieve', () => {
  it('es llano bajo cada pieza de la aldea (si no, los edificios nacerían torcidos)', () => {
    for (const p of buildHamlet()) expect(Math.abs(height(p.x, p.z))).toBeLessThan(1e-9);
  });

  it('es llano en el punto de salida y hondo en la charca', () => {
    expect(height(0, 12)).toBeCloseTo(0, 9);
    expect(height(POND.x, POND.z)).toBeLessThan(POND.level - 0.5);
  });

  it('la malla tiene dos triángulos por celda y ningún índice fuera', () => {
    const g = terrainGrid();
    expect(g.indices.length).toBe(SEGS * SEGS * 6);
    expect(Math.max(...g.indices)).toBe(g.positions.length / 3 - 1);
  });
});

describe('árboles', () => {
  const trees = buildTrees();

  it('son siempre los mismos 22', () => {
    expect(trees.length).toBe(22);
    expect(buildTrees()).toEqual(trees);
  });

  it('ninguno nace en la charca, en un camino, pegado a otro o encima de un edificio', () => {
    const pieces = buildHamlet();
    for (const t of trees) {
      expect(t.y).toBeGreaterThan(-0.35);   // el prado ondula ±0,3 m; la charca baja de -1
      expect(Math.hypot(t.x - POND.x, t.z - POND.z)).toBeGreaterThan(POND.r + 3);
      expect(pathDistance(t.x, t.z)).toBeGreaterThan(2.5);
      for (const o of trees) if (o !== t) expect(Math.hypot(o.x - t.x, o.z - t.z)).toBeGreaterThan(4.5);
      for (const p of pieces) expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeGreaterThan(3);
    }
  });
});
