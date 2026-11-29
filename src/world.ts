import * as THREE from 'three';
import { mulberry32 } from './rng';
import type { Physics } from './physics';
import { height, pathDistance, KEEP_OUT, PATH, POND, CENTER_Z, type Grid } from './terrain';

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

const NOISE = `
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }
float fbm3(vec2 p){ return 0.5*vnoise(p) + 0.3*vnoise(p*2.3+5.0) + 0.2*vnoise(p*5.1+11.0); }
`;

/** Todo lo que se ve y no se rompe: cielo, sol, suelo, agua, hierba, flores, rocas y montes. Sin modelos ni texturas. */
export function buildWorld(scene: THREE.Scene, physics: Physics, lowDetail: boolean, grid: Grid): World {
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

  // suelo: la malla del relieve; el color (manchas, caminos de tierra, orilla, roca en lo empinado) se pinta en el sombreador
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3));
  g.setIndex(new THREE.BufferAttribute(grid.indices, 1));
  g.computeVertexNormals();
  const c = new THREE.Color();
  const tint = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + 0.25 * Math.sin(z * 0.13 + x * 0.05);
  const dryness = (x: number, z: number) => Math.max(0, Math.sin(x * 0.045 + 1.3) * Math.sin(z * 0.06 - 0.4) - 0.35) * 1.4;
  const groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uPath = { value: PATH.map((p) => new THREE.Vector4(...p)) };
    sh.vertexShader = 'varying vec3 vW; varying float vSlope;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = position; vSlope = 1.0 - normal.y;');
    sh.fragmentShader = `varying vec3 vW; varying float vSlope; uniform vec4 uPath[${PATH.length}];\n` + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 P = vW.xz;
      float big = fbm3(P * 0.07), fine = fbm3(P * 0.9), grit = vnoise(P * 6.0);
      float t = 0.5 + 0.25 * sin(P.x * 0.11 + sin(P.y * 0.07) * 2.0) + 0.25 * sin(P.y * 0.13 + P.x * 0.05);
      vec3 col = mix(vec3(0.20, 0.40, 0.12), vec3(0.34, 0.55, 0.17), t);
      col = mix(col, vec3(0.50, 0.52, 0.20), max(0.0, sin(P.x * 0.045 + 1.3) * sin(P.y * 0.06 - 0.4) - 0.35) * 1.4);
      col *= 0.78 + 0.3 * big + 0.16 * fine;
      // caminos: tierra pisada con el borde roto
      float d = 1e9;
      for (int i = 0; i < ${PATH.length}; i++) { vec2 a = uPath[i].xy, b = uPath[i].zw, pa = P - a, ba = b - a;
        d = min(d, length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0))); }
      float path = 1.0 - smoothstep(0.7, 1.9, d + (fine - 0.5) * 1.6);
      vec3 dirt = mix(vec3(0.42, 0.31, 0.19), vec3(0.56, 0.44, 0.28), grit) * (0.85 + 0.3 * fine);
      col = mix(col, dirt, path * 0.92);
      // orilla: barro y arena bajo el nivel del prado
      float shore = smoothstep(-0.02, -0.45, vW.y) * step(vW.y, 0.2) * step(length(P - vec2(${POND.x.toFixed(1)}, ${POND.z.toFixed(1)})), ${(POND.r + 2).toFixed(1)});
      col = mix(col, mix(vec3(0.55, 0.48, 0.32), vec3(0.22, 0.2, 0.15), smoothstep(-0.3, -1.2, vW.y)), shore);
      // roca donde la ladera es empinada
      col = mix(col, vec3(0.42, 0.40, 0.37) * (0.8 + 0.4 * grit), smoothstep(0.035, 0.09, vSlope));
      diffuseColor.rgb = col;`);
  };
  const ground = new THREE.Mesh(g, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);
  // llano de fondo, hasta los montes
  const far = new THREE.Mesh(new THREE.CircleGeometry(900, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x4f8a34 }));
  far.position.y = -2.55;
  scene.add(far);

  // la charca: agua con ondas y brillos del sol
  const water = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 2, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time, sunDir: { value: SUN_DIR } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: NOISE + `uniform float time; uniform vec3 sunDir; varying vec3 vW;
      void main(){
        vec2 P = vW.xz;
        float n1 = vnoise(P * 1.3 + vec2(time * 0.25, time * 0.18)), n2 = vnoise(P * 2.9 - vec2(time * 0.3, time * 0.12));
        vec3 nrm = normalize(vec3((n1 - 0.5) * 0.5, 1.0, (n2 - 0.5) * 0.5));
        vec3 view = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(view, nrm), 0.0), 3.0);
        vec3 col = mix(vec3(0.05, 0.22, 0.28), vec3(0.62, 0.78, 0.92), 0.25 + 0.6 * fres);
        float glint = pow(max(dot(reflect(-sunDir, nrm), view), 0.0), 90.0);
        col += vec3(1.0, 0.92, 0.75) * glint * 1.6 + 0.06 * (n1 * n2);
        gl_FragColor = vec4(col, 0.78 + 0.2 * fres);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  water.position.set(POND.x, POND.level, POND.z);
  scene.add(water);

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
  for (let i = 0, tries = 0; i < nGrass; tries++) {
    const r = Math.pow(rng(), 0.62) * 72, t = rng() * Math.PI * 2;
    const x = Math.cos(t) * r, z = Math.sin(t) * r - 6, y = height(x, z);
    // ni en el agua, ni en mitad del camino (en sus bordes, rala)
    if (tries < nGrass * 3 && (y < -0.1 || pathDistance(x, z) < 0.8 + rng() * 1.2)) continue;
    i++;
    const k = (0.2 + rng() * 0.3) * (0.8 + tint(x, z) * 0.5);
    e.set((rng() - 0.5) * 0.5, rng() * 6.283, (rng() - 0.5) * 0.5);
    grass.setMatrixAt(i - 1, m.compose(p.set(x, y, z), q.setFromEuler(e), s.set(1 + rng() * 0.8, k, 1)));
    grass.setColorAt(i - 1, c.copy(gA).lerp(gB, Math.min(1, tint(x, z) * 0.7 + rng() * 0.4)).lerp(gDry, Math.min(1, dryness(x, z))));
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
      const fx = cx + Math.cos(tt) * rr, fz = cz + Math.sin(tt) * rr, fy = height(fx, fz);
      const hidden = fy < -0.1 || pathDistance(fx, fz) < 1.5;   // bajo el agua o en el camino: se entierra
      p.set(fx, hidden ? -9 : fy + 0.22 + rng() * 0.2, fz);
      flowers.setMatrixAt(fi, m.compose(p, q.identity(), s.set(k, k * 0.55, k)));
      flowers.setColorAt(fi, c.setHex(hue).multiplyScalar(0.85 + rng() * 0.3));
    }
  }
  flowers.frustumCulled = false;
  scene.add(flowers);

  // rocas: bolas facetadas y deformadas, sólidas; unas cuantas a la orilla de la charca
  const nRocks = 40;
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    p.fromBufferAttribute(rp, i);
    const bump = 0.78 + 0.4 * (0.5 + 0.5 * Math.sin(p.x * 3.1 + p.y * 5.3) * Math.cos(p.z * 4.2 + p.x * 1.7));
    rp.setXYZ(i, p.x * bump, p.y * bump * 0.8, p.z * bump);
  }
  rockGeo.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ flatShading: true }), nRocks);
  for (let i = 0, tries = 0; i < nRocks && tries < 2000; tries++) {
    let x: number, z: number;
    if (i < 9) { const t = rng() * 6.283, r = POND.r - 1.5 + rng() * 3; x = POND.x + Math.cos(t) * r; z = POND.z + Math.sin(t) * r; }
    else { const t = rng() * 6.283, r = 9 + rng() * 75; x = Math.cos(t) * r; z = Math.sin(t) * r + CENTER_Z; }
    if (KEEP_OUT.some(([kx, kz]) => Math.hypot(x - kx, z - kz) < 7.5) || pathDistance(x, z) < 2.2) continue;
    const k = i < 9 ? 0.35 + rng() * 0.6 : 0.3 + Math.pow(rng(), 2.2) * 1.9, y = height(x, z);
    const sx = k * (0.8 + rng() * 0.5), sy = k * (0.55 + rng() * 0.4), sz = k * (0.8 + rng() * 0.5);
    rocks.setMatrixAt(i, m.compose(p.set(x, y + sy * 0.25, z), q.setFromEuler(e.set(rng() * 0.5, rng() * 6.283, rng() * 0.5)), s.set(sx, sy, sz)));
    rocks.setColorAt(i, c.setHex(0x8b8a84).multiplyScalar(0.75 + rng() * 0.4));
    if (k > 0.45) physics.fixedBall(x, y + sy * 0.2, z, Math.min(sx, sz) * 0.8);
    i++;
  }
  rocks.castShadow = rocks.receiveShadow = true; rocks.frustumCulled = false;
  scene.add(rocks);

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
