import * as THREE from 'three';

export interface Staff { group: THREE.Group; crystal: THREE.Mesh; setColor(hex: number): void; update(dt: number, charge: number, speed: number): void; }

/** Un tubo a lo largo de una curva, con el grosor que diga `radius(t)` y nudos: TubeGeometry lo hace de grosor fijo. */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, segments: number, sides: number, radius: (t: number) => number) {
  const g = new THREE.TubeGeometry(curve, segments, 1, sides, false);
  const pos = g.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, c);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c);
      // nudos y vetas: el grosor cambia un poco con el ángulo y a lo largo
      const knot = 1 + 0.16 * Math.sin(t * 37 + j * 1.9) * Math.sin(t * 11 + 1.3) + 0.07 * Math.sin(j * 2.4 + t * 90);
      v.multiplyScalar(radius(t) * knot).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** El bastón: una rama retorcida que se enrosca arriba en torno a un cristal, con empuñadura de cuero. Todo por código. */
export function buildStaff(): Staff {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x94663e, roughness: 0.8, metalness: 0, emissive: 0x241509 });
  wood.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec2 vBark;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBark = uv;');
    sh.fragmentShader = 'varying vec2 vBark;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float grain = sin(vBark.y * 26.0 + sin(vBark.x * 70.0) * 2.2) * 0.5 + 0.5;
      float streak = sin(vBark.y * 9.0 + vBark.x * 240.0) * 0.5 + 0.5;
      diffuseColor.rgb *= 0.62 + 0.38 * grain;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.45), streak * 0.35);
      diffuseColor.rgb *= mix(0.75, 1.1, smoothstep(0.0, 1.0, vBark.x));`);
  };

  // la vara: casi recta, con dos quiebros, y arriba un cayado que abraza el cristal
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const shaft = new THREE.CatmullRomCurve3([
    P(0.004, -0.72, 0), P(0, -0.45, 0.006), P(0.014, -0.18, -0.008), P(-0.012, 0.1, 0.006), P(0.012, 0.36, -0.004), P(-0.004, 0.54, 0.004),
    P(-0.04, 0.63, 0), P(-0.088, 0.72, -0.006), P(-0.082, 0.82, 0.004), P(-0.02, 0.885, 0.006), P(0.055, 0.86, -0.004), P(0.082, 0.79, 0), P(0.06, 0.725, 0.006), P(0.022, 0.70, 0),
  ], false, 'catmullrom', 0.5);
  group.add(new THREE.Mesh(taperedTube(shaft, 110, 8, (t) => (t < 0.62 ? 0.03 - 0.008 * t : 0.025 - 0.024 * ((t - 0.62) / 0.38) ** 1.3) + 0.0035), wood));
  // una ramita que sale del tronco y se enrosca por el otro lado
  const twig = new THREE.CatmullRomCurve3([P(0.0, 0.47, 0.012), P(0.045, 0.56, 0.03), P(0.07, 0.66, 0.012), P(0.045, 0.74, -0.03), P(0.0, 0.775, -0.04)]);
  group.add(new THREE.Mesh(taperedTube(twig, 30, 6, (t) => 0.012 - 0.009 * t), wood));
  // contera de metal y empuñadura de cuero con costura
  const iron = new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.45, metalness: 0.8 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.07, 8), iron);
  cap.position.set(0.004, -0.72, 0);
  group.add(cap);
  const leather = new THREE.MeshStandardMaterial({ color: 0x2e1d12, roughness: 0.95 });
  for (let i = 0; i < 9; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0315, 0.0075, 5, 12), leather);
    const t = 0.16 + i * 0.022;
    ring.position.copy(shaft.getPointAt(t)); ring.rotation.set(Math.PI / 2 + (i % 2 ? 0.12 : -0.12), 0, 0);
    group.add(ring);
  }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 5, 12), iron);
  band.position.copy(shaft.getPointAt(0.37)); band.rotation.x = Math.PI / 2;
  group.add(band);

  // el cristal: una gema alargada con el corazón blanco y un halo
  const crystalMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), crystalMat);
  crystal.position.set(-0.004, 0.785, 0); crystal.scale.set(1, 1.55, 1);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  core.scale.set(1, 1.5, 1);
  crystal.add(core);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { color: { value: new THREE.Color(0xff7a2a) }, power: { value: 0.6 } },
    vertexShader: 'varying vec2 v; void main(){ v = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float power; varying vec2 v; void main(){ float d = length(v) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2) * power; gl_FragColor = vec4(color * a, a); }',
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), haloMat);
  halo.position.copy(crystal.position);
  halo.renderOrder = 5;
  group.add(crystal, halo);
  // el cristal alumbra la madera de su alrededor
  const glow = new THREE.PointLight(0xff7a2a, 0.25, 1.2, 2);
  glow.position.copy(crystal.position).add(P(0, 0, 0.08));
  group.add(glow);

  const REST = new THREE.Vector3(0.36, -0.5, -0.72);
  group.position.copy(REST); group.rotation.set(-0.42, -0.18, -0.2);
  let phase = 0, age = 0, lift = 0;
  return {
    group, crystal,
    setColor(hex) { crystalMat.color.setHex(hex); haloMat.uniforms.color.value.setHex(hex); glow.color.setHex(hex); },
    update(dt, charge, speed) {
      age += dt; phase += Math.min(speed, 9) * dt * 1.5;
      lift += ((charge > 0 ? Math.min(1, charge * 1.5) : 0) - lift) * Math.min(1, dt * 12);
      const walk = Math.min(1, speed / 6);
      // respira en reposo, se balancea al andar y sube al cargar
      group.position.set(REST.x + Math.sin(phase) * 0.014 * walk, REST.y + Math.abs(Math.cos(phase)) * 0.02 * walk + Math.sin(age * 1.4) * 0.004 + lift * 0.1, REST.z + lift * 0.04);
      group.rotation.x = -0.42 - lift * 0.18 + Math.sin(age * 1.1) * 0.008;
      crystal.rotation.y += dt * (0.8 + lift * 6);
      const pulse = 1 + lift * 0.9 + Math.sin(age * 3.2) * 0.05 + (charge > 0 ? Math.sin(age * 30) * 0.06 : 0);
      crystal.scale.set(pulse, 1.55 * pulse, pulse);
      haloMat.uniforms.power.value = 0.55 + lift * 0.9 + Math.sin(age * 3.2) * 0.08;
      glow.intensity = 0.25 + lift * 0.8;
    },
  };
}
