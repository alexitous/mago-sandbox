import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { PieceSpec } from './structures';

export interface Piece { body: RAPIER.RigidBody; spec: PieceSpec; mass: number; index: number; }

export const STEP = 1 / 60;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

/** El mundo físico y su dibujo: todas las piezas son un solo InstancedMesh (una llamada de dibujo). */
export class Physics {
  readonly pieces: Piece[] = [];
  readonly mesh: THREE.InstancedMesh;
  private dirty = true;

  private constructor(readonly world: RAPIER.World, specs: PieceSpec[]) {
    world.timestep = STEP;
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(300, 0.5, 300).setFriction(0.9), ground);

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial();
    // Cada cara se oscurece hacia sus bordes y lleva un moteado: se lee como piedra tallada sin usar texturas.
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec2 vFace;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFace = uv;');
      sh.fragmentShader = 'varying vec2 vFace;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fe = min(vFace, 1.0 - vFace);
        float edge = smoothstep(0.0, 0.09, min(fe.x, fe.y));
        vec2 cell = floor(vFace * 7.0);
        float speck = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        diffuseColor.rgb *= mix(0.55, 1.0, edge) * (0.9 + 0.2 * speck);`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, specs.length);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    specs.forEach((spec, index) => {
      _q.setFromAxisAngle(_up, spec.yaw);
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(spec.x, spec.y, spec.z)
          .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setLinearDamping(0.05).setAngularDamping(0.3)
          .setSleeping(true));
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(spec.hx, spec.hy, spec.hz).setDensity(spec.density).setFriction(0.8).setRestitution(0.05), body);
      this.pieces.push({ body, spec, mass: body.mass() || spec.density * 8 * spec.hx * spec.hy * spec.hz, index });
      this.mesh.setColorAt(index, _c.setHex(spec.color));
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.sync();
  }

  static async create(specs: PieceSpec[]): Promise<Physics> {
    await RAPIER.init();
    return new Physics(new RAPIER.World({ x: 0, y: -9.81, z: 0 }), specs);
  }

  fixedCylinder(x: number, z: number, halfHeight: number, radius: number) {
    const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, halfHeight, z));
    this.world.createCollider(RAPIER.ColliderDesc.cylinder(halfHeight, radius), b);
  }

  step() { this.world.step(); }

  /** Lleva al dibujo solo las piezas despiertas; las dormidas no se han movido. */
  sync() {
    let changed = false;
    for (const pc of this.pieces) {
      if (!this.dirty && pc.body.isSleeping()) continue;
      const t = pc.body.translation(), r = pc.body.rotation();
      _p.set(t.x, t.y, t.z); _q.set(r.x, r.y, r.z, r.w);
      _s.set(pc.spec.hx * 2, pc.spec.hy * 2, pc.spec.hz * 2);
      this.mesh.setMatrixAt(pc.index, _m.compose(_p, _q, _s));
      changed = true;
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = false;
  }

  /** Devuelve cada pieza a su sitio. El paso siguiente las despierta y se duermen solas en un par de segundos:
   *  forzar el sueño ahí deja contactos viejos guardados y el edificio revienta al tocarlo. */
  reset() {
    for (const pc of this.pieces) {
      const s = pc.spec;
      _q.setFromAxisAngle(_up, s.yaw);
      pc.body.setTranslation({ x: s.x, y: s.y, z: s.z }, false);
      pc.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, false);
      pc.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      pc.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      pc.body.sleep();
    }
    this.dirty = true;
  }

  wakeAll() { for (const pc of this.pieces) pc.body.wakeUp(); }

  stats() {
    let awake = 0, moved = 0, maxDisp = 0;
    for (const pc of this.pieces) {
      if (!pc.body.isSleeping()) awake++;
      const t = pc.body.translation();
      const d = Math.hypot(t.x - pc.spec.x, t.y - pc.spec.y, t.z - pc.spec.z);
      if (d > 0.5) moved++;
      if (d > maxDisp) maxDisp = d;
    }
    return { pieces: this.pieces.length, awake, moved, maxDisp: +maxDisp.toFixed(3) };
  }
}
