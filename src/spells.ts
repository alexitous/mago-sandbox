import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import type { Fx } from './fx';
import { buildStaff, type Staff } from './staff';

export const SPELLS = [
  { name: 'Fuego', icon: '🔥', color: 0xff7a2a },
  { name: 'Singularidad', icon: '🌀', color: 0xa24dff },
  { name: 'Viento', icon: '💨', color: 0xbfe8ff },
  { name: 'Rayo', icon: '⚡', color: 0xfff27a },
  { name: 'Corte', icon: '🗡️', color: 0x9ff6ff },
] as const;

/** Índice del Corte: su trazo se dibuja arrastrando mientras se mantiene el botón de lanzar. */
export const CUT = 4;
export const CUT_MIN = 1.5, CUT_MAX = 16;

interface Wave { mesh: THREE.Mesh; pos: THREE.Vector3; dir: THREE.Vector3; u: THREE.Vector3; n: THREE.Vector3; half: number; gone: number; hit: Set<number>; }

/** La onda vista en su propio marco: x a lo largo del filo, y fuera del plano de corte, z hacia delante. */
function waveGeometry() {
  const N = 24, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * 2 - 1, zf = -0.55 * t * t, body = 1 - t * t;
    pos.push(t, 0, zf, t, 0, zf - body * 0.7 - 0.02);                      // media luna tumbada en el plano de corte
    pos.push(t, 0.07 * body + 0.012, zf, t, -0.07 * body - 0.012, zf);     // filo de pie: lo que se ve desde atrás
  }
  for (let i = 0; i < N; i++) {
    const a = i * 4, b = a + 4;
    idx.push(a, a + 1, b, b, a + 1, b + 1, a + 2, a + 3, b + 2, b + 2, a + 3, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

interface Ball { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; power: number; }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

/** Los hechizos: qué pasa al pulsar, mantener y soltar, y lo que cada uno le hace a las piezas. */
export class Spells {
  current = 0;
  casts = 0;
  private held = false;
  private charge = 0;
  private cooldown = 0;
  private balls: Ball[] = [];
  private ballGeo = new THREE.SphereGeometry(0.28, 10, 8);
  private ballMat = new THREE.MeshBasicMaterial({ color: 0xffb060 });
  private waves: Wave[] = [];
  private waveGeo = waveGeometry();
  /** El trazo del dedo en píxeles (x a la derecha, y hacia abajo) y el alto de la pantalla: los pone main en cada paso. */
  gestureX = 0; gestureY = 0; viewH = 800;
  cutsHit = 0;
  private hole: THREE.Group;
  private holeOn = false;
  private holePos = new THREE.Vector3();
  private holeAge = 0;
  readonly staff: Staff;
  private orb: THREE.Mesh;
  private lastEye = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private physics: Physics,
              private fx: Fx, private self: RAPIER.RigidBody, private rnd: () => number) {
    // el agujero: esfera negra con un aro
    this.hole = new THREE.Group();
    this.hole.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0x05020a })));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.07, 6, 40), new THREE.MeshBasicMaterial({ color: 0xc58bff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2;
    const ring2 = ring.clone(); ring2.scale.setScalar(1.5);
    this.hole.add(ring, ring2);
    this.hole.visible = false;
    scene.add(this.hole);

    // el bastón, pegado a la cámara
    this.staff = buildStaff();
    this.orb = this.staff.crystal;
    this.lastEye.copy(camera.position);
    camera.add(this.staff.group);
    scene.add(camera);
  }

  select(i: number) {
    if (this.held) this.release();
    const n = SPELLS.length;
    this.current = i === -1 ? (this.current + n - 1) % n : i === -2 ? (this.current + 1) % n : Math.max(0, Math.min(n - 1, i));
    this.staff.setColor(SPELLS[this.current].color);
  }

  private aim(out: THREE.Vector3) { return this.camera.getWorldDirection(out); }
  private tip(out: THREE.Vector3) { return this.orb.getWorldPosition(out); }

  press() {
    if (this.held || this.cooldown > 0) return;
    this.held = true; this.charge = 0;
    if (this.current === 1) { this.holeOn = true; this.holeAge = 0; this.holeTarget(this.holePos); this.hole.visible = true; }
    if (this.current === 2) { this.wind(); this.held = false; }
    if (this.current === 3) { this.lightning(); this.held = false; }
  }

  release() {
    if (!this.held) return;
    this.held = false;
    if (this.current === 0) this.fireball(Math.min(1, 0.35 + this.charge / 1.4));
    if (this.current === 1) this.collapse();
    if (this.current === CUT) this.cut();
  }

  // ---- corte
  /** Ancho en metros de un trazo de `px` píxeles: lo que mide esa línea vista a 8 m. */
  cutWidth(px: number) {
    const perPx = (2 * 8 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.viewH;
    return px < 14 ? 4 : Math.max(CUT_MIN, Math.min(CUT_MAX, px * perPx));
  }

  private cut() {
    this.casts++; this.cooldown = 0.3;
    const gx = this.gestureX, gy = this.gestureY, px = Math.hypot(gx, gy);
    const dir = this.aim(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    // sin trazo (un toque): corte horizontal
    const u = px < 14 ? right : right.multiplyScalar(gx / px).addScaledVector(up, -gy / px).normalize();
    const n = new THREE.Vector3().crossVectors(dir, u).normalize();
    const half = this.cutWidth(px) / 2;
    const mesh = new THREE.Mesh(this.waveGeo, new THREE.MeshBasicMaterial({ color: 0xc8fbff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    const pos = new THREE.Vector3().copy(this.camera.position).addScaledVector(dir, 1.2);
    this.scene.add(mesh);
    this.waves.push({ mesh, pos, dir, u, n, half, gone: 0, hit: new Set() });
  }

  private updateWaves(dt: number) {
    const SPEED = 42, RANGE = 75, r = this.rnd;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i], adv = SPEED * dt;
      // piezas que el filo ha barrido en este paso: a un lado y a otro del plano salen separadas
      for (const pc of this.physics.pieces) {
        if (!pc.active || w.hit.has(pc.id)) continue;
        const t = pc.body.translation();
        _d.set(t.x - w.pos.x, t.y - w.pos.y, t.z - w.pos.z);
        const along = _d.dot(w.dir);
        if (along < -0.8 || along > adv + 0.8) continue;
        const reach = pc.reach;
        if (Math.abs(_d.dot(w.u)) > w.half + reach * 0.5) continue;
        const off = _d.dot(w.n);
        if (Math.abs(off) > 0.45 + reach * 0.6) continue;
        w.hit.add(pc.id); this.cutsHit++;
        const side = off >= 0 ? 1 : -1;
        // a un árbol el filo lo tala: cae entero hacia delante, sin hacerse pedazos
        if (pc.tree) this.physics.kick(pc, w.dir.x * 4.5, 0.5, w.dir.z * 4.5);
        else this.physics.kick(pc, w.n.x * side * 4.5 + w.dir.x * 7, w.n.y * side * 4.5 + w.dir.y * 7 + 1.5, w.n.z * side * 4.5 + w.dir.z * 7);
        this.physics.spin(pc, w.u.x * side * 0.6, w.u.y * side * 0.6, w.u.z * side * 0.6);
        for (let k = 0; k < 3; k++) this.fx.emit(t.x, t.y, t.z, (r() - 0.5) * 8, r() * 6, (r() - 0.5) * 8, 0xd8fdff, 0.35, 0.5, 9);
      }
      w.pos.addScaledVector(w.dir, adv); w.gone += adv;
      // estela a lo largo del filo, y chispas donde roza el suelo
      for (let k = 0; k < 5; k++) {
        const s = (r() * 2 - 1) * w.half;
        this.fx.emit(w.pos.x + w.u.x * s, w.pos.y + w.u.y * s, w.pos.z + w.u.z * s, (r() - 0.5) * 1.5, (r() - 0.5) * 1.5, (r() - 0.5) * 1.5, 0x8eeaff, 0.3, 0.55);
      }
      if (Math.abs(w.u.y) > 0.02) {
        const s = -w.pos.y / w.u.y;
        if (Math.abs(s) < w.half) for (let k = 0; k < 3; k++)
          this.fx.emit(w.pos.x + w.u.x * s, 0.05, w.pos.z + w.u.z * s, (r() - 0.5) * 5, 2 + r() * 5, (r() - 0.5) * 5, 0xc9b98a, 0.5, 0.6, 12);
      }
      const fade = 1 - w.gone / RANGE;
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, fade * 2.5)) * 0.95;
      w.mesh.matrix.makeBasis(w.u, w.n, w.dir).scale(_a.set(w.half, 1 + w.half * 0.25, Math.min(2.2, 0.6 + w.half * 0.3))).setPosition(w.pos);
      if (w.gone >= RANGE) {
        this.scene.remove(w.mesh); (w.mesh.material as THREE.Material).dispose(); this.waves.splice(i, 1);
      }
    }
  }

  // ---- fuego
  private fireball(power: number) {
    this.casts++; this.cooldown = 0.25;
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.scale.setScalar(0.6 + power);
    this.tip(mesh.position);
    this.scene.add(mesh);
    // sale de la punta del bastón, pero va a dar donde señala la mira (si no, pasa de largo junto a lo apuntado)
    this.aim(_a);
    const o = this.camera.position;
    const hit = this.physics.world.castRay(new RAPIER.Ray({ x: o.x, y: o.y, z: o.z }, { x: _a.x, y: _a.y, z: _a.z }), 80, true,
      undefined, undefined, undefined, this.self);
    const target = _b.copy(o).addScaledVector(_a, hit ? Math.max(3, hit.timeOfImpact) : 80);
    this.balls.push({ mesh, vel: target.sub(mesh.position).normalize().multiplyScalar(34), life: 3, power });
  }

  /** Empuja todo lo que haya en el radio; el impulso va con la masa para que piedra y madera salgan parecido. */
  explode(p: THREE.Vector3, radius: number, dv: number) {
    const r = this.rnd;
    for (const pc of this.physics.pieces) {
      if (!pc.active) continue;
      const t = pc.body.translation();
      _d.set(t.x - p.x, t.y - p.y + 0.6, t.z - p.z);
      const d = _d.length();
      if (d > radius) continue;
      const f = (1 - d / radius) * dv;
      _d.multiplyScalar(f / Math.max(d, 0.2));
      this.physics.kick(pc, _d.x, _d.y, _d.z);
      const k = f * 0.15;
      this.physics.spin(pc, (r() - 0.5) * k, (r() - 0.5) * k, (r() - 0.5) * k);
    }
  }

  private boom(p: THREE.Vector3, power: number) {
    const R = 3.5 + power * 5;
    this.explode(p, R, 9 + power * 9);
    this.fx.burst(p, Math.round(50 + power * 90), 6 + power * 9, 0xff8a30, 0.9, 1.6 + power, 6, 3);
    this.fx.burst(p, Math.round(20 + power * 30), 3 + power * 4, 0xffe0a0, 0.5, 2.6 + power * 1.5, 0, 1);
    this.fx.burst(p, 24, 2 + power * 2, 0x6a3a22, 1.6, 2.2, -1.5, 2);
    this.fx.light(p, 0xff9040, 60 + power * 120);
  }

  // ---- singularidad
  private holeTarget(out: THREE.Vector3) {
    this.aim(_a);
    out.copy(this.camera.position).addScaledVector(_a, 14);
    if (out.y < 3) out.y = 3;
    return out;
  }

  private collapse() {
    this.casts++; this.cooldown = 0.4;
    this.holeOn = false; this.hole.visible = false;
    this.explode(this.holePos, 7, 15);
    this.fx.burst(this.holePos, 110, 14, 0xb070ff, 0.8, 1.6, 2, 0);
    this.fx.light(this.holePos, 0xa060ff, 120);
  }

  // ---- viento
  private wind() {
    this.casts++; this.cooldown = 0.45;
    this.aim(_a);
    const o = this.camera.position, R = 18;
    for (const pc of this.physics.pieces) {
      if (!pc.active) continue;
      const t = pc.body.translation();
      _d.set(t.x - o.x, t.y - o.y, t.z - o.z);
      const d = _d.length();
      if (d > R || _d.dot(_a) / Math.max(d, 0.01) < 0.82) continue;
      const f = (1 - d / R) * 17;
      this.physics.kick(pc, _a.x * f, _a.y * f + f * 0.25, _a.z * f);
    }
    this.tip(_b);
    const r = this.rnd;
    for (let i = 0; i < 70; i++) {
      const s = 18 + r() * 16;
      this.fx.emit(_b.x + (r() - 0.5), _b.y + (r() - 0.5), _b.z + (r() - 0.5),
        _a.x * s + (r() - 0.5) * 6, _a.y * s + (r() - 0.5) * 6, _a.z * s + (r() - 0.5) * 6, 0xcfeeff, 0.35 + r() * 0.35, 0.5 + r() * 0.5);
    }
  }

  // ---- rayo
  private lightning() {
    this.casts++; this.cooldown = 0.3;
    this.aim(_a);
    const o = this.camera.position;
    const hit = this.physics.world.castRay(new RAPIER.Ray({ x: o.x, y: o.y, z: o.z }, { x: _a.x, y: _a.y, z: _a.z }), 90, true,
      undefined, undefined, undefined, this.self);
    const dist = hit ? hit.timeOfImpact : 90;
    const end = new THREE.Vector3().copy(o).addScaledVector(_a, dist);
    this.fx.bolt(this.tip(new THREE.Vector3()), end, 0xfff6a8);
    if (hit) {
      this.explode(end, 3.4, 10);
      this.fx.burst(end, 40, 7, 0xfff27a, 0.45, 1.2, 8, 2);
      this.fx.light(end, 0xfff6c0, 90);
    }
  }

  update(dt: number) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.held) this.charge += dt;
    const r = this.rnd;

    // el bastón respira, se balancea al andar y sube al cargar
    const lift = this.held ? Math.min(1, this.charge * 1.5) : 0;
    const speed = Math.hypot(this.camera.position.x - this.lastEye.x, this.camera.position.z - this.lastEye.z) / Math.max(dt, 1e-4);
    this.lastEye.copy(this.camera.position);
    this.staff.update(dt, this.held ? Math.max(this.charge, 0.01) : 0, speed);
    if (this.held && this.current === 0) {
      this.tip(_b);
      this.fx.emit(_b.x, _b.y, _b.z, (r() - 0.5) * 1.5, r() * 1.5, (r() - 0.5) * 1.5, 0xff8a30, 0.35, 0.25 + lift * 0.3);
    }

    this.updateWaves(dt);

    // bolas de fuego en vuelo
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i], p = b.mesh.position;
      b.vel.y -= 2.5 * dt; b.life -= dt;
      const sp = b.vel.length(), stepLen = sp * dt;
      const hit = this.physics.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: b.vel.x / sp, y: b.vel.y / sp, z: b.vel.z / sp }),
        stepLen + 0.3, true, undefined, undefined, undefined, this.self);
      if (hit || b.life <= 0) {
        if (hit) p.addScaledVector(b.vel, Math.max(0, hit.timeOfImpact - 0.15) / sp);
        this.boom(p, b.power);
        this.scene.remove(b.mesh); this.balls.splice(i, 1);
        continue;
      }
      p.addScaledVector(b.vel, dt);
      for (let k = 0; k < 2; k++) this.fx.emit(p.x, p.y, p.z, (r() - 0.5) * 2, (r() - 0.5) * 2, (r() - 0.5) * 2, 0xff8a30, 0.4, 0.9);
    }

    // el agujero tira de todo lo cercano y lo hace girar
    if (this.holeOn) {
      this.holeAge += dt;
      this.holePos.lerp(this.holeTarget(_b), Math.min(1, dt * 4));
      this.hole.position.copy(this.holePos);
      const grow = Math.min(1, this.holeAge * 2.5);
      this.hole.scale.setScalar(grow * (1 + Math.sin(this.holeAge * 9) * 0.04));
      this.hole.children[1].rotation.z += dt * 3; this.hole.children[2].rotation.z -= dt * 2;
      this.hole.children[1].rotation.x = Math.PI / 2 + Math.sin(this.holeAge * 1.3) * 0.25;
      const R = 16, P = this.holePos;
      for (const pc of this.physics.pieces) {
        if (!pc.active) continue;
        const t = pc.body.translation();
        _d.set(P.x - t.x, P.y - t.y, P.z - t.z);
        const d = _d.length();
        if (d > R) continue;
        _d.multiplyScalar(1 / Math.max(d, 0.05));
        const acc = (60 * (1 - d / R) + 14) * grow;
        // tirón hacia el centro + giro alrededor del eje vertical + contra la gravedad
        this.physics.kick(pc, (_d.x * acc - _d.z * 16) * dt, (_d.y * acc + 9.81) * dt, (_d.z * acc + _d.x * 16) * dt);
        if (d < 2.4 && !pc.rooted) { const v = pc.body.linvel(); pc.body.setLinvel({ x: v.x * 0.9, y: v.y * 0.9, z: v.z * 0.9 }, true); }
      }
      for (let k = 0; k < 4; k++) {
        const a = r() * 6.283, rad = 3 + r() * 5, y = (r() - 0.5) * 3;
        const x = P.x + Math.cos(a) * rad, z = P.z + Math.sin(a) * rad;
        this.fx.emit(x, P.y + y, z, (P.x - x) * 1.6 - Math.sin(a) * 4, -y * 1.6, (P.z - z) * 1.6 + Math.cos(a) * 4, 0xa860ff, 0.55, 0.7);
      }
    }
  }
}
