import * as THREE from 'three';
import { height } from './terrain';

const MAX = 1400;

/** Todas las partículas del juego en un solo Points, más un destello de luz y los rayos. */
export class Fx {
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private base = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private size0 = new Float32Array(MAX);
  private next = 0;
  private geo = new THREE.BufferGeometry();
  private flash = new THREE.PointLight(0xffffff, 0, 40, 1.6);
  private flashLife = 0;
  private bolts: { line: THREE.Line; life: number }[] = [];
  private rnd: () => number;

  constructor(private scene: THREE.Scene, rnd: () => number) {
    this.rnd = rnd;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader: 'attribute float size; attribute vec3 color; varying vec3 c; uniform float scale; void main(){ c = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.1,-mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 c; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d); gl_FragColor = vec4(c * a, a); }',
    });
    const pts = new THREE.Points(this.geo, mat);
    pts.frustumCulled = false;
    scene.add(pts, this.flash);
    this.mat = mat;
  }
  private mat: THREE.ShaderMaterial;

  setViewport(heightPx: number) { this.mat.uniforms.scale.value = heightPx * 0.9; }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, life: number, size: number, gravity = 0) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.base[i * 3] = ((color >> 16) & 255) / 255; this.base[i * 3 + 1] = ((color >> 8) & 255) / 255; this.base[i * 3 + 2] = (color & 255) / 255;
    this.life[i] = this.span[i] = life; this.size0[i] = size; this.grav[i] = gravity;
  }

  burst(p: THREE.Vector3, n: number, speed: number, color: number, life: number, size: number, gravity = 0, up = 0) {
    const r = this.rnd;
    for (let i = 0; i < n; i++) {
      const t = r() * 6.283, u = r() * 2 - 1, k = Math.sqrt(1 - u * u), v = speed * (0.3 + r() * 0.7);
      this.emit(p.x, p.y, p.z, Math.cos(t) * k * v, u * v + up, Math.sin(t) * k * v, color, life * (0.5 + r() * 0.5), size * (0.6 + r() * 0.8), gravity);
    }
  }

  light(p: THREE.Vector3, color: number, intensity: number) {
    this.flash.position.copy(p); this.flash.color.setHex(color); this.flash.intensity = intensity; this.flashLife = 1;
  }

  bolt(from: THREE.Vector3, to: THREE.Vector3, color: number) {
    const pts: THREE.Vector3[] = [], n = 12, len = from.distanceTo(to), r = this.rnd;
    for (let i = 0; i <= n; i++) {
      const p = from.clone().lerp(to, i / n);
      if (i > 0 && i < n) p.add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(Math.min(1.6, len * 0.06)));
      pts.push(p);
      if (i % 2 === 0) this.emit(p.x, p.y, p.z, 0, 0, 0, color, 0.25, 0.5);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true }));
    line.frustumCulled = false;
    this.scene.add(line);
    this.bolts.push({ line, life: 0.18 });
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { if (this.size[i] !== 0) this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const f = Math.max(0, this.life[i] / this.span[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.grav[i] > 0 && this.pos[i * 3 + 1] < 1.5) {   // solo lo que cae, y solo cerca del suelo
        const gy = height(this.pos[i * 3], this.pos[i * 3 + 2]) + 0.03;
        if (this.pos[i * 3 + 1] < gy) { this.pos[i * 3 + 1] = gy; this.vel[i * 3 + 1] *= -0.3; }
      }
      this.col[i * 3] = this.base[i * 3] * f; this.col[i * 3 + 1] = this.base[i * 3 + 1] * f * f; this.col[i * 3 + 2] = this.base[i * 3 + 2] * f * f;
      this.size[i] = this.size0[i] * (0.4 + 0.6 * f);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    if (this.flashLife > 0) { this.flashLife -= dt * 3.5; this.flash.intensity *= Math.max(0, 1 - dt * 7); if (this.flashLife <= 0) this.flash.intensity = 0; }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life -= dt;
      (b.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, b.life / 0.18);
      if (b.life <= 0) { this.scene.remove(b.line); b.line.geometry.dispose(); (b.line.material as THREE.Material).dispose(); this.bolts.splice(i, 1); }
    }
  }
}
