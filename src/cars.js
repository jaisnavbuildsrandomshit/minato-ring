// Loads the Blender-built bodies and poses them from the physics state.
import * as THREE from 'three';
import { CAR_VS, CAR_FS, GLASS_FS } from './shaders.js';
import { PAINTS } from './hud.js';
import { unpack, bytesOf } from './pack.js';
import kestrel from './assets/kestrel.bin'; import vanta from './assets/vanta.bin'; import mako from './assets/mako.bin'; import ronin from './assets/ronin.bin'; import comet from './assets/comet.bin'; import dune from './assets/dune.bin';
const SRC = { kestrel, vanta, mako, ronin, comet, dune };

// Camera layers. Each view renders only what it needs, at the detail it needs.
export const LAYER = { main: 0, mirror: 1, cube: 2, carShadow: 3, cityShadow: 4, heroShadow: 5 };

const linear = hex => new THREE.Color().setStyle(hex, THREE.SRGBColorSpace).toArray();
const FINISH = [[.7, [1, .12, .08]], [.35, [.85, .92, 1]], [1, [.2, .7, 1]], [.6, [1, .5, .08]], [1, [.1, .55, 1]]];   // flake strength, accent light, same order as PAINTS

const loaded = {};
function geometry(pos, nor, ma, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aMA', new THREE.BufferAttribute(ma, 2, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3.4); return g;
}
export function loadCar(id) {
  return loaded[id] ??= (async () => {
    const zip = bytesOf(SRC[id]);   // decoded only when a car is wanted
    const buf = await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), n = new DataView(buf).getUint32(0, true);
    const { meta, lods } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), own = unpack(new Uint8Array(buf, 4 + n), lods, geometry), base = id === 'kestrel' ? own : (await loadCar('kestrel')).lods;
    return { meta, lods: own.map((l, i) => ({ ...base[i], ...l })) };
  })();
}

export class CarModel {
  constructor(data, U, hero) {
    this.meta = data.meta; this.group = new THREE.Group(); this.tilt = new THREE.Group(); this.group.add(this.tilt);
    this.u = { uPaint: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() }, uFlake: { value: 1 }, uBrake: { value: 0 }, uHead: { value: 1 }, uDetail: { value: hero ? 1 : 0 }, uMask: { value: hero ? 0 : 1 } };
    const uniforms = { ...U, ...this.u };
    const paint = new THREE.ShaderMaterial({ uniforms, vertexShader: CAR_VS, fragmentShader: CAR_FS, side: THREE.DoubleSide });
    const glass = new THREE.ShaderMaterial({ uniforms, vertexShader: CAR_VS, fragmentShader: GLASS_FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const depth = new THREE.ShaderMaterial({ uniforms, vertexShader: CAR_VS, fragmentShader: 'void main() { gl_FragColor = vec4(1.); }', side: THREE.DoubleSide });
    const early = depth.clone(); early.uniforms = uniforms; early.colorWrite = false;   // depth first, so hidden bodywork and walls are never shaded
    this.lods = data.lods.map((l, i) => {
      const parts = [], mesh = (geo, mat, parent, layers) => { const m = new THREE.Mesh(geo, mat); m.layers.disableAll(); layers.forEach(v => m.layers.enable(v)); parent.add(m); parts.push(m); return m; };
      // the hero car: full detail on screen, medium in the wet road, medium in shadows, absent from its own reflection
      const show = hero ? [[LAYER.main], [LAYER.mirror], []][i] : i === 2 ? [LAYER.main, LAYER.mirror, LAYER.cube] : [LAYER.main], sh = hero ? LAYER.heroShadow : LAYER.carShadow, shadow = hero ? i === 1 : i === 2;
      if (show.length) { mesh(l.body, paint, this.tilt, show); mesh(l.body, early, this.tilt, show.filter(v => v === LAYER.main)).renderOrder = -2; mesh(l.glass, glass, this.tilt, hero ? show : [LAYER.main]).renderOrder = 5; }
      const wheels = [0, 1, 2, 3].map(() => { const steer = new THREE.Group(), spin = new THREE.Group(); steer.add(spin); this.group.add(steer); if (show.length) { mesh(l.wheel, paint, spin, show); if (i < 2) mesh(l.brake, paint, steer, hero ? show : [LAYER.main]); } if (shadow) this.cast.push(mesh(l.wheel, depth, spin, [sh])); return { steer, spin }; });
      if (shadow) this.cast.push(mesh(l.body, depth, this.tilt, [sh]));
      return { parts, wheels };
    });
    this.hero = hero; this.level = -1; this.setLod(0);
  }
  cast = [];
  setPaint(i) { this.u.uPaint.value.set(...linear(PAINTS[i].hex)); this.u.uGlow.value.set(...FINISH[i][1]); this.u.uFlake.value = FINISH[i][0]; }
  setLod(n) { if (this.hero || n === this.level) return; this.level = n; this.lods.forEach((l, i) => l.parts.forEach(m => { if (this.cast.includes(m)) return; m.visible = i === n || i === 2; if (i === n) m.layers.enable(LAYER.main); else m.layers.disable(LAYER.main); })); }   // reflections always use the lightest model
  /** car: physics state. Everything visual (squat, roll, steering, wheel spin) comes straight from it. */
  pose(car, camPos, full) {
    if (this.hero && full !== this.full) { this.full = full; for (const m of this.lods[0].parts) if (!this.cast.includes(m)) m.visible = full; for (const m of this.lods[1].parts) if (!this.cast.includes(m)) full ? m.layers.disable(LAYER.main) : m.layers.enable(LAYER.main); }
    const g = this.group, m = this.meta; g.position.set(car.x, 0, car.z); g.rotation.y = car.yaw; this.tilt.position.y = car.heave; this.tilt.rotation.set(car.pitch, 0, car.roll);
    for (const l of this.lods) for (let i = 0; i < 4; i++) { const left = i % 2 === 0, w = l.wheels[i], z = i < 2 ? m.axleF : m.axleR; w.steer.position.set(left ? m.track : -m.track, m.wheelR, z); w.steer.rotation.y = (left ? 0 : Math.PI) - car.wheels[i].steer; w.steer.scale.setScalar(m.wheelScale); w.spin.rotation.x = left ? car.wheels[i].spin : -car.wheels[i].spin; }
    if (camPos) { const d = Math.hypot(camPos.x - car.x, camPos.z - car.z); g.visible = d < 420; this.setLod(full && d < 8 ? 0 : d < 14 ? 1 : 2); }
  }
}
