import * as THREE from 'three';
import { mulberry32 } from './rng';
import type { Physics } from './physics';

const HORIZON = 0xf0d2c2, ZENITH = 0x4f74c8;

/** Todo lo que se ve y no se rompe: cielo, suelo, hierba, flores, árboles y montes. Sin modelos ni texturas. */
export function buildWorld(scene: THREE.Scene, physics: Physics, lowDetail: boolean) {
  const rng = mulberry32(42);
  scene.fog = new THREE.Fog(0xdcc9cc, 55, 260);

  // cielo: una cúpula con degradado
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(380, 20, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(ZENITH) }, bottom: { value: new THREE.Color(HORIZON) } },
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float h; void main(){ float t = pow(clamp(h*1.15+0.05,0.0,1.0),0.55); gl_FragColor = vec4(mix(bottom, top, t),1.0); }',
    }));
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xd6e4ff, 0x4d5c33, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.9);
  sun.position.set(40, 60, 25);
  scene.add(sun);

  // suelo con manchas de color por vértice
  const g = new THREE.PlaneGeometry(600, 600, 80, 80);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(0x5f9a3c), b = new THREE.Color(0x7fb04a), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = 0.5 + 0.25 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + 0.25 * Math.sin(z * 0.13 + x * 0.05);
    c.copy(a).lerp(b, n);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();

  // hierba: conos finos
  const nGrass = lowDetail ? 3500 : 7000;
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.06, 0.4, 3), new THREE.MeshLambertMaterial(), nGrass);
  const greens = [0x4f8a30, 0x64a03c, 0x7ab648, 0x58923a];
  for (let i = 0; i < nGrass; i++) {
    const r = Math.sqrt(rng()) * 60, t = rng() * Math.PI * 2, k = 0.6 + rng() * 1.1;
    p.set(Math.cos(t) * r, 0.2 * k, Math.sin(t) * r + 0);
    e.set((rng() - 0.5) * 0.4, rng() * 6.28, (rng() - 0.5) * 0.4);
    grass.setMatrixAt(i, m.compose(p, q.setFromEuler(e), s.set(1, k, 1)));
    grass.setColorAt(i, c.setHex(greens[Math.floor(rng() * greens.length)]));
  }
  scene.add(grass);

  // flores: a corros de un mismo color
  const nFlowers = lowDetail ? 1400 : 2800;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.08, 0), new THREE.MeshLambertMaterial(), nFlowers);
  const petals = [0x4f6fe0, 0xf07fb0, 0xf6f1e4, 0xe24a3a, 0xf4d04a];
  let fi = 0;
  while (fi < nFlowers) {
    const r = Math.sqrt(rng()) * 58, t = rng() * Math.PI * 2;
    const cx = Math.cos(t) * r, cz = Math.sin(t) * r, hue = petals[Math.floor(rng() * petals.length)], spread = 2 + rng() * 5;
    const n = Math.min(nFlowers - fi, 20 + Math.floor(rng() * 50));
    for (let j = 0; j < n; j++, fi++) {
      const rr = Math.sqrt(rng()) * spread, tt = rng() * 6.28, k = 0.7 + rng() * 0.8;
      p.set(cx + Math.cos(tt) * rr, 0.16 + rng() * 0.12, cz + Math.sin(tt) * rr);
      flowers.setMatrixAt(fi, m.compose(p, q.identity(), s.set(k, k * 0.7, k)));
      flowers.setColorAt(fi, c.setHex(hue));
    }
  }
  scene.add(flowers);

  // árboles: tronco y dos copas facetadas; el tronco es sólido
  const nTrees = 16;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.34, 2.6, 6), new THREE.MeshLambertMaterial({ color: 0x5b4028 }), nTrees);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), nTrees * 2);
  const leaves = [0x3f7d3a, 0x4c8f3e, 0x5a9a44, 0xd98a3a];
  const keepOut = [[-9, -9], [9, -10], [0, -17], [0, -32], [0, 12], [3.5, -1]];
  for (let i = 0; i < nTrees; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 30; tries++) {
      const r = 14 + rng() * 42, t = rng() * Math.PI * 2;
      x = Math.cos(t) * r; z = Math.sin(t) * r - 8;
      if (keepOut.every(([kx, kz]) => Math.hypot(x - kx, z - kz) > 8.5)) break;
    }
    const k = 0.85 + rng() * 0.6;
    trunks.setMatrixAt(i, m.compose(p.set(x, 1.3 * k, z), q.identity(), s.set(k, k, k)));
    const hue = c.setHex(leaves[Math.floor(rng() * leaves.length)]).clone();
    crowns.setMatrixAt(i * 2, m.compose(p.set(x, 3.2 * k, z), q.setFromEuler(e.set(rng(), rng() * 6, rng())), s.set(1.9 * k, 1.6 * k, 1.9 * k)));
    crowns.setColorAt(i * 2, hue);
    crowns.setMatrixAt(i * 2 + 1, m.compose(p.set(x + (rng() - 0.5) * k, 4.5 * k, z + (rng() - 0.5) * k), q.setFromEuler(e.set(rng(), rng() * 6, rng())), s.set(1.3 * k, 1.2 * k, 1.3 * k)));
    crowns.setColorAt(i * 2 + 1, hue.multiplyScalar(1.12));
    physics.fixedCylinder(x, z, 1.3 * k, 0.32 * k);
  }
  scene.add(trunks, crowns);

  // montes al fondo
  const nHills = 14;
  const hills = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: 0x6f7f9c, flatShading: true }), nHills);
  for (let i = 0; i < nHills; i++) {
    const t = (i / nHills) * Math.PI * 2 + rng() * 0.3, r = 190 + rng() * 40, h = 40 + rng() * 55, w = 50 + rng() * 40;
    hills.setMatrixAt(i, m.compose(p.set(Math.cos(t) * r, h / 2 - 2, Math.sin(t) * r), q.setFromEuler(e.set(0, rng() * 6, 0)), s.set(w, h, w)));
  }
  scene.add(hills);
}
