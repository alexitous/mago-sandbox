import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import type { Fx } from './fx';

export const SPELLS = [
  { name: 'Fuego', icon: '🔥', color: 0xff7a2a },
  { name: 'Singularidad', icon: '🌀', color: 0xa24dff },
  { name: 'Viento', icon: '💨', color: 0xbfe8ff },
  { name: 'Rayo', icon: '⚡', color: 0xfff27a },
] as const;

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
  private hole: THREE.Group;
  private holeOn = false;
  private holePos = new THREE.Vector3();
  private holeAge = 0;
  readonly staff: THREE.Group;
  private orb: THREE.Mesh;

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
    this.staff = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x6a4424 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 1.1, 6), wood);
    const crook = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 12, Math.PI * 1.4), wood);
    crook.position.set(0.09, 0.55, 0); crook.rotation.z = Math.PI * 0.1;
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 1), new THREE.MeshBasicMaterial({ color: SPELLS[0].color }));
    this.orb.position.set(0.09, 0.56, 0);
    this.staff.add(pole, crook, this.orb);
    this.staff.position.set(0.46, -0.42, -0.8); this.staff.rotation.set(-0.3, 0, -0.3); this.staff.scale.setScalar(0.85);
    camera.add(this.staff);
    scene.add(camera);
  }

  select(i: number) {
    if (this.held) this.release();
    const n = SPELLS.length;
    this.current = i === -1 ? (this.current + n - 1) % n : i === -2 ? (this.current + 1) % n : Math.max(0, Math.min(n - 1, i));
    (this.orb.material as THREE.MeshBasicMaterial).color.setHex(SPELLS[this.current].color);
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
  }

  // ---- fuego
  private fireball(power: number) {
    this.casts++; this.cooldown = 0.25;
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.scale.setScalar(0.6 + power);
    this.tip(mesh.position);
    this.scene.add(mesh);
    this.balls.push({ mesh, vel: this.aim(new THREE.Vector3()).multiplyScalar(34), life: 3, power });
  }

  /** Empuja todo lo que haya en el radio; el impulso va con la masa para que piedra y madera salgan parecido. */
  explode(p: THREE.Vector3, radius: number, dv: number) {
    const r = this.rnd;
    for (const pc of this.physics.pieces) {
      const t = pc.body.translation();
      _d.set(t.x - p.x, t.y - p.y + 0.6, t.z - p.z);
      const d = _d.length();
      if (d > radius) continue;
      const f = (1 - d / radius) * dv * pc.mass;
      _d.multiplyScalar(f / Math.max(d, 0.2));
      pc.body.applyImpulse({ x: _d.x, y: _d.y, z: _d.z }, true);
      const k = f * 0.15;
      pc.body.applyTorqueImpulse({ x: (r() - 0.5) * k, y: (r() - 0.5) * k, z: (r() - 0.5) * k }, true);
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
      const t = pc.body.translation();
      _d.set(t.x - o.x, t.y - o.y, t.z - o.z);
      const d = _d.length();
      if (d > R || _d.dot(_a) / Math.max(d, 0.01) < 0.82) continue;
      const f = (1 - d / R) * 17 * pc.mass;
      pc.body.applyImpulse({ x: _a.x * f, y: _a.y * f + f * 0.25, z: _a.z * f }, true);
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

    // el bastón sube al cargar
    const lift = this.held ? Math.min(1, this.charge * 1.5) : 0;
    this.staff.position.y += ((-0.42 + lift * 0.1) - this.staff.position.y) * Math.min(1, dt * 12);
    this.orb.scale.setScalar(1 + lift * 1.2 + (this.held ? Math.sin(this.charge * 30) * 0.1 : 0));
    if (this.held && this.current === 0) {
      this.tip(_b);
      this.fx.emit(_b.x, _b.y, _b.z, (r() - 0.5) * 1.5, r() * 1.5, (r() - 0.5) * 1.5, 0xff8a30, 0.35, 0.25 + lift * 0.3);
    }

    // bolas de fuego en vuelo
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i], p = b.mesh.position;
      b.vel.y -= 6 * dt; b.life -= dt;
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
        const t = pc.body.translation();
        _d.set(P.x - t.x, P.y - t.y, P.z - t.z);
        const d = _d.length();
        if (d > R) continue;
        _d.multiplyScalar(1 / Math.max(d, 0.05));
        const acc = (60 * (1 - d / R) + 14) * grow;
        const m = pc.mass * dt;
        // tirón hacia el centro + giro alrededor del eje vertical + contra la gravedad
        pc.body.applyImpulse({ x: (_d.x * acc - _d.z * 16) * m, y: (_d.y * acc + 9.81) * m, z: (_d.z * acc + _d.x * 16) * m }, true);
        if (d < 2.4) { const v = pc.body.linvel(); pc.body.setLinvel({ x: v.x * 0.9, y: v.y * 0.9, z: v.z * 0.9 }, true); }
      }
      for (let k = 0; k < 4; k++) {
        const a = r() * 6.283, rad = 3 + r() * 5, y = (r() - 0.5) * 3;
        const x = P.x + Math.cos(a) * rad, z = P.z + Math.sin(a) * rad;
        this.fx.emit(x, P.y + y, z, (P.x - x) * 1.6 - Math.sin(a) * 4, -y * 1.6, (P.z - z) * 1.6 + Math.cos(a) * 4, 0xa860ff, 0.55, 0.7);
      }
    }
  }
}
