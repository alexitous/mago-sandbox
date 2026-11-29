import * as THREE from 'three';
import { mulberry32 } from './rng';
import type { Physics } from './physics';

const HORIZON = 0xf6d3b8, ZENITH = 0x3f6fd0, FOG = 0xe6cfc4;
/** De dónde viene el sol (a la espalda y a la derecha del punto de salida: las fachadas quedan iluminadas). */
export const SUN_DIR = new THREE.Vector3(0.64, 0.58, 0.4).normalize();

export interface World { update(dt: number, eye: THREE.Vector3): void; setShadows(on: boolean): void; }

const SKY_VERT = 'varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const SKY_FRAG = `
uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform float time; varying vec3 dir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<4;i++){ s += a*noise(p); p = p*2.03 + 7.1; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(dir);
  float t = pow(clamp(d.y*1.1+0.03, 0.0, 1.0), 0.5);
  vec3 col = mix(bottom, top, t);
  float s = max(dot(d, sunDir), 0.0);
  col += vec3(1.0, 0.8, 0.55) * (pow(s, 900.0)*4.0 + pow(s, 40.0)*0.35 + pow(s, 5.0)*0.18);
  if (d.y > 0.01) {
    vec2 uv = d.xz / (d.y + 0.14) * 1.1 + vec2(time*0.008, time*0.003);
    float c = smoothstep(0.5, 0.78, fbm(uv)) * smoothstep(0.01, 0.16, d.y);
    vec3 lit = mix(vec3(1.0, 0.86, 0.8), vec3(1.0), clamp(d.y*2.0, 0.0, 1.0)) * (0.92 + 0.25*pow(s, 3.0));
    col = mix(col, lit, c*0.9);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Una brizna: tira que se estrecha, oscura abajo y clara arriba, con la normal hacia el cielo para que tome la luz del suelo. */
function bladeGeometry() {
  const g = new THREE.BufferGeometry();
  const w = 0.032;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * 0.7, 0.5, 0, w * 0.7, 0.5, 0, 0, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([0.45, 0.5, 0.4, 0.45, 0.5, 0.4, 0.8, 0.85, 0.7, 0.8, 0.85, 0.7, 1.15, 1.2, 0.95], 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  return g;
}

/** Todo lo que se ve y no se rompe: cielo, sol, suelo, hierba, flores, árboles y montes. Sin modelos ni texturas. */
export function buildWorld(scene: THREE.Scene, physics: Physics, lowDetail: boolean): World {
  const rng = mulberry32(42);
  const time = { value: 0 };
  scene.fog = new THREE.Fog(FOG, 60, 300);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(420, 24, 14),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(ZENITH) }, bottom: { value: new THREE.Color(HORIZON) }, sunDir: { value: SUN_DIR }, time },
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    }));
  sky.frustumCulled = false;
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xbcd3ff, 0x56603a, 1.0));
  const sun = new THREE.DirectionalLight(0xffe9c8, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(lowDetail ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -44; sc.right = 44; sc.top = 44; sc.bottom = -44; sc.near = 1; sc.far = 220;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // suelo: manchas de color por vértice, del mismo verde que el pie de la hierba
  const g = new THREE.PlaneGeometry(700, 700, 100, 100);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(0x3f7426), b = new THREE.Color(0x5c9433), dry = new THREE.Color(0x8a8f3c), c = new THREE.Color();
  const tint = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + 0.25 * Math.sin(z * 0.13 + x * 0.05);
  const dryness = (x: number, z: number) => Math.max(0, Math.sin(x * 0.045 + 1.3) * Math.sin(z * 0.06 - 0.4) - 0.35) * 1.4;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    c.copy(a).lerp(b, tint(x, z)).lerp(dry, dryness(x, z));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  scene.add(ground);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();

  // hierba: briznas que se mecen (el vaivén va en el sombreador de vértices, no cuesta nada en la CPU)
  const nGrass = lowDetail ? 22000 : 40000;
  const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  grassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = vec3(position);
      vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float sway = sin(uTime*1.6 + root.x*0.31 + root.z*0.23) * 0.6 + sin(uTime*3.1 + root.x*0.9 - root.z*0.7) * 0.25;
      transformed.x += sway * 0.28 * position.y * position.y;
      transformed.z += sway * 0.12 * position.y * position.y;`);
    // las dos caras de la brizna toman la misma luz (si no, el envés sale negro)
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
  };
  const grass = new THREE.InstancedMesh(bladeGeometry(), grassMat, nGrass);
  const gA = new THREE.Color(0x4f9a2c), gB = new THREE.Color(0x86c24a), gDry = new THREE.Color(0xb9b450);
  for (let i = 0; i < nGrass; i++) {
    const r = Math.pow(rng(), 0.62) * 70, t = rng() * Math.PI * 2;
    const x = Math.cos(t) * r, z = Math.sin(t) * r - 6;
    const k = (0.2 + rng() * 0.3) * (0.8 + tint(x, z) * 0.5);
    e.set((rng() - 0.5) * 0.5, rng() * 6.283, (rng() - 0.5) * 0.5);
    grass.setMatrixAt(i, m.compose(p.set(x, 0, z), q.setFromEuler(e), s.set(1 + rng() * 0.8, k, 1)));
    grass.setColorAt(i, c.copy(gA).lerp(gB, Math.min(1, tint(x, z) * 0.7 + rng() * 0.4)).lerp(gDry, Math.min(1, dryness(x, z))));
  }
  grass.frustumCulled = false; grass.receiveShadow = true;
  scene.add(grass);

  // flores: a corros de un mismo color, asomando sobre la hierba
  const nFlowers = lowDetail ? 2200 : 4200;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), new THREE.MeshLambertMaterial(), nFlowers);
  const petals = [0x5a78ff, 0xff86bd, 0xfffaf0, 0xff4f3a, 0xffd84a, 0xc98bff];
  let fi = 0;
  while (fi < nFlowers) {
    const r = Math.pow(rng(), 0.7) * 66, t = rng() * Math.PI * 2;
    const cx = Math.cos(t) * r, cz = Math.sin(t) * r - 6, hue = petals[Math.floor(rng() * petals.length)], spread = 2 + rng() * 6;
    const n = Math.min(nFlowers - fi, 25 + Math.floor(rng() * 70));
    for (let j = 0; j < n; j++, fi++) {
      const rr = Math.sqrt(rng()) * spread, tt = rng() * 6.283, k = 0.7 + rng() * 0.9;
      p.set(cx + Math.cos(tt) * rr, 0.22 + rng() * 0.2, cz + Math.sin(tt) * rr);
      flowers.setMatrixAt(fi, m.compose(p, q.identity(), s.set(k, k * 0.55, k)));
      flowers.setColorAt(fi, c.setHex(hue).multiplyScalar(0.85 + rng() * 0.3));
    }
  }
  flowers.frustumCulled = false;
  scene.add(flowers);

  // árboles: tronco y tres copas facetadas; el tronco es sólido
  const nTrees = 22;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.36, 2.8, 7), new THREE.MeshLambertMaterial({ color: 0x5b4028 }), nTrees);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), nTrees * 3);
  const leaves = [0x3f8a3a, 0x4f9c3e, 0x62a846, 0x2f7438, 0xe09a3c, 0xd4683a];
  const keepOut = [[-9, -9], [9, -10], [0, -17], [0, -32], [0, 12], [3.5, -1]];
  for (let i = 0; i < nTrees; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 30; tries++) {
      const r = 15 + rng() * 48, t = rng() * Math.PI * 2;
      x = Math.cos(t) * r; z = Math.sin(t) * r - 8;
      if (keepOut.every(([kx, kz]) => Math.hypot(x - kx, z - kz) > 9)) break;
    }
    const k = 0.9 + rng() * 0.8;
    trunks.setMatrixAt(i, m.compose(p.set(x, 1.4 * k, z), q.identity(), s.set(k, k, k)));
    const hue = new THREE.Color(leaves[Math.floor(rng() * leaves.length)]);
    const blobs = [[0, 3.3, 0, 2.0, 1.6], [0.9, 4.1, 0.4, 1.4, 1.2], [-0.6, 4.6, -0.5, 1.25, 1.1]];
    blobs.forEach(([bx, by, bz, w, h], j) => {
      const jx = (rng() - 0.5) * 0.6, jz = (rng() - 0.5) * 0.6;
      crowns.setMatrixAt(i * 3 + j, m.compose(p.set(x + (bx + jx) * k, by * k, z + (bz + jz) * k), q.setFromEuler(e.set(rng() * 3, rng() * 6, rng() * 3)), s.set(w * k, h * k, w * k)));
      crowns.setColorAt(i * 3 + j, c.copy(hue).multiplyScalar(0.9 + j * 0.12));
    });
    physics.fixedCylinder(x, z, 1.4 * k, 0.34 * k);
  }
  trunks.castShadow = crowns.castShadow = true; trunks.receiveShadow = true;
  trunks.frustumCulled = crowns.frustumCulled = false;
  scene.add(trunks, crowns);

  // lomas verdes cerca y montes azulados con nieve al fondo
  const nKnolls = 12;
  const knolls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshLambertMaterial({ color: 0x5d9638 }), nKnolls);
  for (let i = 0; i < nKnolls; i++) {
    const t = (i / nKnolls) * Math.PI * 2 + rng() * 0.4, r = 125 + rng() * 45, w = 45 + rng() * 45, h = 9 + rng() * 14;
    knolls.setMatrixAt(i, m.compose(p.set(Math.cos(t) * r, -2, Math.sin(t) * r), q.identity(), s.set(w, h, w * (0.7 + rng() * 0.6))));
  }
  knolls.frustumCulled = false;
  scene.add(knolls);

  const nPeaks = 16;
  const cone = new THREE.ConeGeometry(1, 1, 7, 3);
  const cp = cone.attributes.position, cc = new Float32Array(cp.count * 3);
  for (let i = 0; i < cp.count; i++) {
    const h = cp.getY(i) + 0.5;
    c.setHex(0x66799e).lerp(new THREE.Color(0xf4f1f6), THREE.MathUtils.smoothstep(h, 0.5, 0.75));
    cc[i * 3] = c.r; cc[i * 3 + 1] = c.g; cc[i * 3 + 2] = c.b;
  }
  cone.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  const peaks = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), nPeaks);
  for (let i = 0; i < nPeaks; i++) {
    const t = (i / nPeaks) * Math.PI * 2 + rng() * 0.3, r = 215 + rng() * 50, h = 50 + rng() * 75, w = 55 + rng() * 45;
    peaks.setMatrixAt(i, m.compose(p.set(Math.cos(t) * r, h / 2 - 3, Math.sin(t) * r), q.setFromEuler(e.set(0, rng() * 6, 0)), s.set(w, h, w)));
  }
  peaks.frustumCulled = false;
  scene.add(peaks);

  return {
    update(dt, eye) {
      time.value += dt;
      // la sombra sigue al jugador a saltos de 4 m, para que no tiemble al andar
      const cx = Math.round(eye.x / 4) * 4, cz = Math.round(eye.z / 4) * 4;
      sun.target.position.set(cx, 0, cz - 8);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 110);
      sky.position.set(eye.x, 0, eye.z);
    },
    setShadows(on) { sun.castShadow = on; },
  };
}
