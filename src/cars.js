// Turns the block models into scene objects and poses them from the physics state.
import * as THREE from 'three';
import { VOX_VS, VOX_FS } from './shaders.js';
import { PAINTS } from './hud.js';
import { model } from './garage.js';

// Camera layers. Each view renders only what it needs.
export const LAYER = { main: 0, mirror: 1, cube: 2, carShadow: 3, cityShadow: 4, heroShadow: 5 };

const linear = hex => new THREE.Color().setStyle(hex, THREE.SRGBColorSpace).toArray();
/** three.js geometry for a block mesh. */
export function blocks(m, Geo = THREE.BufferGeometry) {
  const g = new Geo(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('aN', new THREE.BufferAttribute(m.nor, 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(m.col, 4, true)); g.setAttribute('aU', new THREE.BufferAttribute(m.uv, 2)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); g.computeBoundingSphere(); return g;
}
const loaded = {};
export const loadCar = id => loaded[id] ??= (() => { const m = model(id), p = m.body.pos; let top = 0; for (let i = 0; i < p.length; i += 3) if (p[i + 2] > 1.1 && Math.abs(p[i]) < .7) top = Math.max(top, p[i + 1]); return { meta: { ...m.meta, eye: Math.max(1.12, top + .24) },       // eye: bonnet camera height, clear of the bodywork
   body: blocks(m.body), wheel: blocks(m.wheel) }; })();

export class CarModel {
  constructor(data, U, hero) {
    this.meta = data.meta; this.group = new THREE.Group(); this.tilt = new THREE.Group(); this.group.add(this.tilt);
    this.u = { uPaint: { value: new THREE.Vector3() }, uAccent: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() }, uBrake: { value: 0 }, uHead: { value: 1 }, uMask: { value: hero ? 0 : 1 } };
    const uniforms = { ...U, ...this.u }, skin = new THREE.ShaderMaterial({ uniforms, vertexShader: VOX_VS, fragmentShader: VOX_FS }), depth = new THREE.ShaderMaterial({ uniforms, vertexShader: VOX_VS, fragmentShader: 'void main() { gl_FragColor = vec4(1.); }' });
    // the player's car is left out of the reflections it carries itself
    const show = hero ? [LAYER.main, LAYER.mirror] : [LAYER.main, LAYER.mirror, LAYER.cube], cast = [hero ? LAYER.heroShadow : LAYER.carShadow];
    const add = (geo, parent) => { for (const [mat, layers] of [[skin, show], [depth, cast]]) { const m = new THREE.Mesh(geo, mat); m.layers.disableAll(); layers.forEach(v => m.layers.enable(v)); parent.add(m); } };
    add(data.body, this.tilt); this.wheels = [0, 1, 2, 3].map(() => { const steer = new THREE.Group(), spin = new THREE.Group(); steer.add(spin); this.group.add(steer); add(data.wheel, spin); return { steer, spin }; });
  }
  setPaint(i) { const p = PAINTS[i]; this.u.uPaint.value.set(...linear(p.hex)); this.u.uAccent.value.set(...linear(p.trim)); this.u.uGlow.value.set(...linear(p.glow)); }
  /** car: physics state. Everything visual (squat, roll, steering, wheel spin) comes straight from it. */
  pose(car, camPos) {
    const g = this.group, m = this.meta; g.position.set(car.x, 0, car.z); g.rotation.y = car.yaw; this.tilt.position.y = car.heave; this.tilt.rotation.set(car.pitch, 0, car.roll);
    for (let i = 0; i < 4; i++) { const left = i % 2 === 0, w = this.wheels[i]; w.steer.position.set(left ? m.track : -m.track, m.wheelR + Math.max(0, car.heave * .6), i < 2 ? m.axleF : m.axleR); w.steer.rotation.y = (left ? 0 : Math.PI) - car.wheels[i].steer; w.spin.rotation.x = left ? car.wheels[i].spin : -car.wheels[i].spin; }
    if (camPos) g.visible = Math.hypot(camPos.x - car.x, camPos.z - car.z) < 420;
  }
}
