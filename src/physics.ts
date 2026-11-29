import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { PieceSpec } from './structures';
import type { TreeSpec } from './trees';
import type { Grid } from './terrain';

/** Algo que los hechizos pueden empujar: un ladrillo, un árbol entero o un trozo de árbol. */
export interface Piece {
  id: number;
  body: RAPIER.RigidBody;
  mass: number;
  /** Radio aproximado, para saber si un filo lo alcanza. */
  reach: number;
  home: { x: number; y: number; z: number; q: THREE.Quaternion };
  /** Los trozos de un árbol no existen hasta que el árbol se hace pedazos. */
  active: boolean;
  /** Un árbol en pie: no se mueve hasta que algo lo arranca. */
  rooted: boolean;
  stress: number;
  born: number;
  tree?: Tree;
}

interface Visual { mesh: THREE.InstancedMesh; slot: number; scale: THREE.Vector3; src: Piece; lp: THREE.Vector3; lq: THREE.Quaternion; }
interface Tree { spec: TreeSpec; top: Piece; parts: Piece[]; visuals: Visual[]; locals: { p: THREE.Vector3; q: THREE.Quaternion }[]; state: 0 | 1 | 2; }

export const STEP = 1 / 60;
/** Cambio de velocidad (m/s) que arranca un árbol, acumulado, y el que de un solo golpe lo hace pedazos. */
export const UPROOT = 2.5, SHATTER = 9.5;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0), _zero = new THREE.Vector3(), _id = new THREE.Quaternion();
const rot = (q: THREE.Quaternion) => ({ x: q.x, y: q.y, z: q.z, w: q.w });

/** El mundo físico y su dibujo: cada clase de pieza (sillares, troncos, copas) es un solo InstancedMesh. */
export class Physics {
  readonly pieces: Piece[] = [];
  readonly mesh: THREE.InstancedMesh;
  readonly logs: THREE.InstancedMesh;
  readonly crowns: THREE.InstancedMesh;
  readonly trees: Tree[] = [];
  /** Se llama cuando un árbol se hace pedazos: dónde y de qué color eran sus hojas. */
  onShatter: (p: THREE.Vector3, leaf: number) => void = () => {};
  private visuals: Visual[] = [];
  private dirty = true;
  private tick = 0;

  private constructor(readonly world: RAPIER.World, specs: PieceSpec[], trees: TreeSpec[], grid: Grid) {
    world.timestep = STEP;
    // suelo: la malla del relieve, y debajo un tope por si algo la atraviesa
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.trimesh(grid.positions, grid.indices).setFriction(0.9), ground);
    world.createCollider(RAPIER.ColliderDesc.cuboid(600, 0.5, 600).setTranslation(0, -3.6, 0).setFriction(0.9), ground);

    // ---- sillares, ladrillos y tablones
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
    this.mesh = this.instanced(new THREE.BoxGeometry(1, 1, 1), mat, specs.length);
    specs.forEach((spec, slot) => {
      _q.setFromAxisAngle(_up, spec.yaw);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(spec.x, spec.y, spec.z).setRotation(rot(_q))
        .setLinearDamping(0.05).setAngularDamping(0.3).setSleeping(true));
      world.createCollider(RAPIER.ColliderDesc.cuboid(spec.hx, spec.hy, spec.hz).setDensity(spec.density).setFriction(0.8).setRestitution(0.05), body);
      const pc = this.piece(body, spec.density * 8 * spec.hx * spec.hy * spec.hz, Math.max(spec.hx, spec.hy, spec.hz), true);
      this.visual(this.mesh, slot, pc, spec.hx * 2, spec.hy * 2, spec.hz * 2, spec.color);
    });

    // ---- árboles: tocón fijo, y encima un solo cuerpo (tronco y copas) que puede caer entero o hacerse pedazos
    const bark = new THREE.MeshLambertMaterial();
    bark.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec2 vFace;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFace = uv;');
      sh.fragmentShader = 'varying vec2 vFace;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float groove = sin(vFace.x * 75.0 + sin(vFace.y * 11.0) * 2.5);
        diffuseColor.rgb *= 0.78 + 0.22 * groove + 0.12 * sin(vFace.x * 23.0 + vFace.y * 5.0);`);
    };
    this.logs = this.instanced(new THREE.CylinderGeometry(0.84, 1, 2, 9), bark, trees.length * 3);
    this.crowns = this.instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), trees.length * 3);
    const WOOD = 0.6, LEAF = 0.07;
    const cylMass = (r: number, hh: number) => Math.PI * r * r * hh * 2 * WOOD;
    const ballMass = (r: number) => (4 / 3) * Math.PI * r * r * r * LEAF;

    trees.forEach((t, i) => {
      const k = t.k, sr = 0.36 * k;
      // tocón
      const stump = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, t.y + 0.15 * k, t.z));
      world.createCollider(RAPIER.ColliderDesc.cylinder(0.45 * k, sr), stump);
      this.logs.setMatrixAt(i * 3, _m.compose(_p.set(t.x, t.y + 0.15 * k, t.z), _id, new THREE.Vector3(sr, 0.45 * k, sr)));
      this.logs.setColorAt(i * 3, _c.setHex(t.bark));

      // lo que hay encima, visto desde el centro del cuerpo entero
      const cy = 2.4 * k;
      const defs = [
        { kind: 'log' as const, y: 1.2 * k, r: 0.3 * k, hh: 0.6 * k },
        { kind: 'log' as const, y: 2.4 * k, r: 0.25 * k, hh: 0.6 * k },
        ...t.blobs.map((b) => ({ kind: 'crown' as const, ...b })),
      ];
      const topBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, t.y + cy, t.z).setLinearDamping(0.1).setAngularDamping(0.4));
      let mass = 0;
      const tree: Tree = { spec: t, top: null as unknown as Piece, parts: [], visuals: [], locals: [], state: 0 };
      const made: { lp: THREE.Vector3; lq: THREE.Quaternion; body: RAPIER.RigidBody; m: number; reach: number; scale: [number, number, number]; kind: 'log' | 'crown' }[] = [];
      for (const d of defs) {
        const lp = new THREE.Vector3(d.kind === 'crown' ? d.x : 0, d.y - cy, d.kind === 'crown' ? d.z : 0);
        const lq = d.kind === 'crown' ? new THREE.Quaternion().setFromEuler(new THREE.Euler(d.rx, d.ry, d.rz)) : new THREE.Quaternion();
        const cr = d.kind === 'crown' ? 0.72 * Math.min(d.w, d.h) : d.r * 0.92;
        const desc = () => (d.kind === 'crown' ? RAPIER.ColliderDesc.ball(cr).setDensity(LEAF) : RAPIER.ColliderDesc.cylinder(d.hh, cr).setDensity(WOOD)).setFriction(0.9);
        world.createCollider(desc().setTranslation(lp.x, lp.y, lp.z), topBody);
        const m = d.kind === 'crown' ? ballMass(cr) : cylMass(cr, d.hh);
        mass += m;
        // el mismo trozo como cuerpo suelto, apagado hasta que el árbol se rompa
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(t.x + lp.x, t.y + cy + lp.y, t.z + lp.z).setRotation(rot(lq))
          .setLinearDamping(d.kind === 'crown' ? 0.6 : 0.1).setAngularDamping(d.kind === 'crown' ? 0.8 : 0.3).setEnabled(false));
        world.createCollider(desc(), body);
        made.push({ lp, lq, body, m, reach: d.kind === 'crown' ? Math.max(d.w, d.h) : d.hh, kind: d.kind,
          scale: d.kind === 'crown' ? [d.w, d.h, d.w] : [d.r, d.hh, d.r] });
      }
      tree.top = this.piece(topBody, mass, 2.3 * k, true);
      tree.top.rooted = true; tree.top.tree = tree;
      made.forEach((md, j) => {
        const part = this.piece(md.body, md.m, md.reach, false);
        part.tree = tree;
        tree.parts.push(part); tree.locals.push({ p: md.lp, q: md.lq });
        const isLog = md.kind === 'log';
        const v = this.visual(isLog ? this.logs : this.crowns, isLog ? i * 3 + 1 + j : i * 3 + (j - 2), tree.top, md.scale[0], md.scale[1], md.scale[2],
          isLog ? t.bark : _c.setHex(t.leaf).multiplyScalar(0.9 + (j - 2) * 0.12).getHex());
        v.lp.copy(md.lp); v.lq.copy(md.lq);
        tree.visuals.push(v);
      });
      this.trees.push(tree);
    });
    for (const im of [this.mesh, this.logs, this.crowns]) if (im.instanceColor) im.instanceColor.needsUpdate = true;
    this.logs.instanceMatrix.needsUpdate = true;
    this.sync();
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number) {
    const im = new THREE.InstancedMesh(geo, mat, n);
    im.frustumCulled = false; im.castShadow = im.receiveShadow = true;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return im;
  }

  private piece(body: RAPIER.RigidBody, mass: number, reach: number, active: boolean): Piece {
    const t = body.translation(), r = body.rotation();
    const pc: Piece = { id: this.pieces.length, body, mass, reach, active, rooted: false, stress: 0, born: -1,
      home: { x: t.x, y: t.y, z: t.z, q: new THREE.Quaternion(r.x, r.y, r.z, r.w) } };
    this.pieces.push(pc);
    return pc;
  }

  private visual(mesh: THREE.InstancedMesh, slot: number, src: Piece, sx: number, sy: number, sz: number, color: number) {
    const v: Visual = { mesh, slot, src, scale: new THREE.Vector3(sx, sy, sz), lp: new THREE.Vector3(), lq: new THREE.Quaternion() };
    mesh.setColorAt(slot, _c.setHex(color));
    this.visuals.push(v);
    return v;
  }

  static async create(specs: PieceSpec[], trees: TreeSpec[], grid: Grid): Promise<Physics> {
    await RAPIER.init();
    return new Physics(new RAPIER.World({ x: 0, y: -9.81, z: 0 }), specs, trees, grid);
  }

  fixedBall(x: number, y: number, z: number, radius: number) {
    const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    this.world.createCollider(RAPIER.ColliderDesc.ball(radius), b);
  }

  step() { this.world.step(); this.tick++; }

  /** Empuja una pieza con un cambio de velocidad (m/s): así piedra y madera reaccionan parecido.
   *  Un árbol en pie aguanta hasta UPROOT acumulado; un golpe de SHATTER o más lo hace pedazos. */
  kick(pc: Piece, dx: number, dy: number, dz: number) {
    if (!pc.active || pc.born === this.tick) return;
    const tree = pc.tree;
    if (tree && pc === tree.top) {
      const dv = Math.hypot(dx, dy, dz);
      if (dv >= SHATTER) { this.shatter(tree, dx, dy, dz); return; }
      if (pc.rooted) {
        pc.stress += dv;
        if (pc.stress < UPROOT) return;
        pc.rooted = false; tree.state = 1; this.dirty = true;
        pc.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      }
    }
    pc.body.applyImpulse({ x: dx * pc.mass, y: dy * pc.mass, z: dz * pc.mass }, true);
  }

  /** Giro, en las mismas unidades que kick. Un árbol en pie no gira. */
  spin(pc: Piece, x: number, y: number, z: number) {
    if (!pc.active || pc.rooted || pc.born === this.tick) return;
    pc.body.applyTorqueImpulse({ x: x * pc.mass, y: y * pc.mass, z: z * pc.mass }, true);
  }

  private shatter(tree: Tree, dx: number, dy: number, dz: number) {
    const top = tree.top, tb = top.body, t = tb.translation(), r = tb.rotation(), v = top.rooted ? { x: 0, y: 0, z: 0 } : tb.linvel();
    const tq = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    tree.parts.forEach((part, i) => {
      const L = tree.locals[i];
      _p.copy(L.p).applyQuaternion(tq);
      _q.copy(tq).multiply(L.q);
      // cada trozo sale con el golpe y algo hacia fuera del tronco, para que no caigan en bloque
      const f = 0.55 + 0.12 * (i % 4);
      part.body.setEnabled(true);
      part.body.setTranslation({ x: t.x + _p.x, y: t.y + _p.y, z: t.z + _p.z }, true);
      part.body.setRotation(rot(_q), true);
      part.body.setLinvel({ x: v.x + dx * f + _p.x * 1.5, y: v.y + dy * f + 1.5, z: v.z + dz * f + _p.z * 1.5 }, true);
      part.body.setAngvel({ x: (i % 3) - 1, y: (i % 2) * 2 - 1, z: ((i + 1) % 3) - 1 }, true);
      part.active = true; part.born = this.tick;
      const vis = tree.visuals[i];
      vis.src = part; vis.lp.set(0, 0, 0); vis.lq.identity();
    });
    tb.setEnabled(false);
    top.active = false; top.rooted = false; tree.state = 2; this.dirty = true;
    this.onShatter(new THREE.Vector3(t.x, t.y + 1.2 * tree.spec.k, t.z), tree.spec.leaf);
  }

  /** Lleva al dibujo solo lo que se mueve; lo dormido y lo que sigue en pie no ha cambiado. */
  sync() {
    const touched = new Set<THREE.InstancedMesh>();
    for (const v of this.visuals) {
      const src = v.src;
      if (!this.dirty && (src.rooted || src.body.isSleeping())) continue;
      const t = src.body.translation(), r = src.body.rotation();
      _q.set(r.x, r.y, r.z, r.w);
      _p.copy(v.lp).applyQuaternion(_q); _p.x += t.x; _p.y += t.y; _p.z += t.z;
      _q.multiply(v.lq);
      v.mesh.setMatrixAt(v.slot, _m.compose(_p, _q, v.scale));
      touched.add(v.mesh);
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
    this.dirty = false;
  }

  /** Devuelve cada pieza a su sitio y replanta los árboles. El paso siguiente despierta lo recolocado y se duerme solo
   *  en un par de segundos: forzar el sueño ahí deja contactos viejos guardados y el edificio revienta al tocarlo. */
  reset() {
    for (const tree of this.trees) {
      tree.parts.forEach((part, i) => {
        part.body.setEnabled(false); part.active = false;
        const v = tree.visuals[i];
        v.src = tree.top; v.lp.copy(tree.locals[i].p); v.lq.copy(tree.locals[i].q);
      });
      const top = tree.top;
      top.body.setEnabled(true);
      top.body.setBodyType(RAPIER.RigidBodyType.Fixed, false);
      top.active = true; top.rooted = true; top.stress = 0; tree.state = 0;
    }
    for (const pc of this.pieces) {
      if (!pc.active) continue;
      pc.body.setTranslation(pc.home, false);
      pc.body.setRotation(rot(pc.home.q), false);
      if (pc.rooted) continue;
      pc.body.setLinvel(_zero, false);
      pc.body.setAngvel(_zero, false);
      pc.body.sleep();
    }
    this.dirty = true;
  }

  wakeAll() { for (const pc of this.pieces) if (pc.active && !pc.rooted) pc.body.wakeUp(); }

  stats() {
    let awake = 0, moved = 0, maxDisp = 0, count = 0;
    for (const pc of this.pieces) {
      if (!pc.active) continue;
      count++;
      if (!pc.rooted && !pc.body.isSleeping()) awake++;
      const t = pc.body.translation();
      const d = Math.hypot(t.x - pc.home.x, t.y - pc.home.y, t.z - pc.home.z);
      if (d > 0.5) moved++;
      if (d > maxDisp) maxDisp = d;
    }
    const trees = [0, 0, 0];
    for (const t of this.trees) trees[t.state]++;
    return { pieces: count, awake, moved, maxDisp: +maxDisp.toFixed(3), treesStanding: trees[0], treesFelled: trees[1], treesShattered: trees[2] };
  }
}
