import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Physics } from './physics';
import type { Input } from './input';
import { height } from './terrain';

const HALF = 0.5, RAD = 0.35, EYE = 0.7, SPEED = 6.5, JUMP = 6.5, GRAV = 20;

/** El mago: una cápsula que camina con el controlador de personaje de Rapier, y la cámara en sus ojos. */
export class Player {
  yaw = 0; pitch = 0;
  readonly body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private ctrl: RAPIER.KinematicCharacterController;
  private vy = 0;
  private grounded = true;

  constructor(physics: Physics, private camera: THREE.PerspectiveCamera) {
    const w = physics.world;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, HALF + RAD + 0.05, 12));
    this.collider = w.createCollider(RAPIER.ColliderDesc.capsule(HALF, RAD), this.body);
    this.ctrl = w.createCharacterController(0.03);
    this.ctrl.enableAutostep(0.55, 0.2, false);
    this.ctrl.enableSnapToGround(0.3);
    this.ctrl.setApplyImpulsesToDynamicBodies(true);
    this.ctrl.setCharacterMass(70);
    camera.rotation.order = 'YXZ';
    this.place();
  }

  teleport(x: number, y: number, z: number) {
    this.body.setTranslation({ x, y: height(x, z) + y + HALF + RAD + 0.05, z }, true);
    this.vy = 0; this.place();
  }

  update(dt: number, input: Input) {
    const sens = 0.0028;
    this.yaw -= input.lookDX * sens; this.pitch -= input.lookDY * sens;
    input.lookDX = input.lookDY = 0;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch));

    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const vx = (-s * input.moveY + c * input.moveX) * SPEED;
    const vz = (-c * input.moveY - s * input.moveX) * SPEED;
    if (input.jump && this.grounded) this.vy = JUMP;
    input.jump = false;
    this.vy -= GRAV * dt;

    this.ctrl.computeColliderMovement(this.collider, { x: vx * dt, y: this.vy * dt, z: vz * dt });
    const mv = this.ctrl.computedMovement();
    this.grounded = this.ctrl.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = 0;
    const t = this.body.translation();
    const nx = Math.max(-110, Math.min(110, t.x + mv.x)), nz = Math.max(-110, Math.min(110, t.z + mv.z));
    // por si algo lo cuela bajo el suelo, nunca más abajo que el relieve
    const ny = Math.max(height(nx, nz) + HALF + RAD, t.y + mv.y);
    this.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.camera.position.set(nx, ny + EYE, nz);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private place() {
    const t = this.body.translation();
    this.camera.position.set(t.x, t.y + EYE, t.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  position() { const t = this.body.translation(); return { x: +t.x.toFixed(2), y: +t.y.toFixed(2), z: +t.z.toFixed(2) }; }
}
