// The frame: shadows, live reflections, mirrored street, scene, volumetric fog, glow, then one pass for fog, glow and tone map, and a sharpener.
import * as THREE from 'three';
import * as S from './shaders.js';
import { VOL, MAP, BOUNDS } from './world.js';
import { drawAtlas } from './signs.js';
import { LAYER, blocks as blockGeo } from './cars.js';
import { skins, TEX, SKINS, noise, NOISE } from './skins.js';
import { SKY } from './props.js';
import { upsideDown } from './vox.js';

export const QUALITY = {
  Ultra: { dpr: 2, msaa: 4, steps: 14, fog: .5, mirror: 1, cube: 256, faces: 2, shadow: 2048, sun: 4096, rain: 9000, min: .7 },
  High: { dpr: 1.5, msaa: 4, steps: 12, fog: .36, mirror: .75, cube: 128, faces: 1, shadow: 1024, sun: 4096, rain: 6000, min: .72 },
  Medium: { dpr: 1.25, msaa: 2, steps: 7, fog: .3, mirror: .6, cube: 128, faces: 1, shadow: 1024, sun: 2048, rain: 3500, lazy: 1, min: .64 },
};
/** Many blocks of one kind in a single draw. Every view picks the blocks it can see; choose(part, distance) names the range of the part to draw, or -1 for none. */
const seen = new THREE.Frustum(), toClip = new THREE.Matrix4();
class Blocks extends THREE.Mesh {
  constructor(geometry, material, parts, eye, choose, near = false) {
    super(geometry, material); Object.assign(this, { parts, eye, choose, near, isBatchedMesh: true, _multiDrawStarts: new Int32Array(parts.length), _multiDrawCounts: new Int32Array(parts.length), _multiDrawCount: 0, _multiDrawInstances: null, _colorsTexture: null, dist: new Float64Array(parts.length) });      // the fields three.js reads for its own batches
  }
  onBeforeRender(gl, scene, cam) {
    seen.setFromProjectionMatrix(toClip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(this.matrixWorld)); const { x, z } = this.eye, { dist, _multiDrawStarts: starts, _multiDrawCounts: counts } = this; let n = 0;
    for (const p of this.parts) {
      const b = p.ball; if (!seen.intersectsSphere(b)) continue; const dx = b.center.x - x, dz = b.center.z - z, d = Math.sqrt(dx * dx + dz * dz) - b.radius, k = this.choose(p, d); if (k < 0) continue; let i = n++;
      if (this.near) for (; i && dist[i - 1] > d; i--) { dist[i] = dist[i - 1]; starts[i] = starts[i - 1]; counts[i] = counts[i - 1]; }       // nearest first, sorted in place: nothing is made each frame
      dist[i] = d; starts[i] = p.ranges[k][0] * 4; counts[i] = p.ranges[k][1];
    }
    this._multiDrawCount = n;
  }
}
export const PUFFS = 700;
const HALF = THREE.HalfFloatType, u = value => ({ value });
const DROPS = 14000, noFrag = s => s.replaceAll('gl_FragCoord.xy', 'vec2(0.)').replace(/\b(dFdx|dFdy|fwidth)\(/g, '0. * (').replace(/textureLod\((uSunMap|uShL|uShH), [^;]*?, 0\.\)/g, '1.');       // shared GLSL also runs in vertex shaders, where reading a shadow map crashes the AMD driver

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.autoClear = false; gl.info.autoReset = false; this.scene = new THREE.Scene(); this.scale = 1; this.frame = 0; this.sunDir = new THREE.Vector3(0, 1, 0); this.floor = .5; this.glow = .06;
    this.small = gl.extensions.has('EXT_color_buffer_float') ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, internalFormat: 'R11F_G11F_B10F' } : { type: HALF };      // bright colours in half the memory; nothing here needs alpha
    const flat = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); flat.needsUpdate = true;
    const cube = new THREE.WebGLCubeRenderTarget(1); this.none = { flat, cube: cube.texture };
    this.U = { uVolC: u(null), uVolD: u(null), uSkin: u(null), uNoise: u(null), uEnv: u(cube.texture), uShL: u(null), uShH: u(null), uSunMap: u(null), uSunM: u(new THREE.Matrix4()), uShHead: u(0), uShLM: u(new THREE.Matrix4()), uShHM: u(new THREE.Matrix4()), uShLD: u(new THREE.Vector3(0, 1, 0)), uCamP: u(new THREE.Vector3()), uTime: u(0), uPass: u(0), uShade: u(0), uMir: u(1),
      uCarA: u(Array.from({ length: S.NCARS }, () => new THREE.Vector4())), uCarB: u(Array.from({ length: S.NCARS }, () => new THREE.Vector4())), uAtlas: u(null), uMap: u(null), uMirror: u(flat), uTaps: u(9), uRes: u(new THREE.Vector2(1, 1)), uLand: u(new THREE.Vector4()), uSea: u(1e5), uBoxes: u(null), uLap: u(0), uRain: u(1), uVel: u(new THREE.Vector3()), uAmt: u(1), uFogC: u(new THREE.Vector3()), uFogD: u(1), uAmb: u(new THREE.Vector3()), uSky: u(new THREE.Vector3()), uHorizon: u(new THREE.Vector3()), uGlow: u(new THREE.Vector3()), uDamp: u(1), uDrops: u(1), uSunC: u(new THREE.Vector3()), uSunD: u(new THREE.Vector3(0, 1, 0)), uShSun: u(0), uLamp: u(1), uCloud: u(new THREE.Vector3()), uPaint: u(new THREE.Vector3(1, 1, 1)), uAccent: u(new THREE.Vector3(1, 1, 1)), uBrake: u(0), uHead: u(1) }; this.setMood();
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); this.quad.frustumCulled = false; this.quadScene = new THREE.Scene().add(this.quad); this.quadCam = new THREE.Camera();
    const pass = (fs, un) => new THREE.ShaderMaterial({ vertexShader: S.FS_VS, fragmentShader: fs, uniforms: un, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.mVol = pass(S.VOLUME_FS, { ...this.U, uDepth: u(null), uInvVP: u(new THREE.Matrix4()), uSteps: u(32), ...Object.fromEntries(['uBeamP', 'uBeamC', 'uBeamD'].map(k => [k, u(Array.from({ length: S.BEAMS }, () => new THREE.Vector4()))])) }); this.mCalm = pass(S.CALM_FS, { uTex: u(null), uDepth: u(null), uPx: u(new THREE.Vector2()), uNear: u(.15), uFar: u(3000) });
    this.mDown = pass(S.DOWN_FS, { uTex: u(null), uPx: u(new THREE.Vector2()), uFirst: u(0), uFloor: u(.5) }); this.mUp = pass(S.UP_FS, { uTex: u(null), uPx: u(new THREE.Vector2()), uGain: u(1) }); this.mUp.blending = THREE.AdditiveBlending; this.mUp.transparent = true;
    this.mFinal = pass(S.FINAL_FS, { uTex: u(null), uBloom: u(null), uFog: u(null), uDepth: u(null), uTime: this.U.uTime, uExposure: u(1.5), uGlowAmt: u(.06), uWet: u(1), uFade: u(1), uNear: u(.15), uFar: u(3000), uRes: this.U.uRes, uFogRes: u(new THREE.Vector2()) }); this.mUpscale = pass(S.UPSCALE_FS, { uTex: u(null), uIn: this.U.uRes }); this.mSharpen = pass(S.SHARPEN_FS, { uTex: u(null), uSharp: u(.6) });
    this.shCamL = new THREE.OrthographicCamera(-13, 13, 13, -13, 1, 70); this.shCamL.layers.set(LAYER.carShadow); this.shCamL.layers.enable(LAYER.heroShadow);
    this.shCamH = new THREE.PerspectiveCamera(66, 1.6, .4, 75); this.shCamH.layers.set(LAYER.carShadow); this.shCamH.layers.enable(LAYER.propShadow);
    this.sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000); this.sunCam.layers.set(LAYER.propShadow); this.sunCam.layers.enable(LAYER.sun); this.lightDir = new THREE.Vector3(0, 1, 0);
  }

  textures() {
    const tex = d => { const t = new THREE.DataArrayTexture(d, TEX, TEX, SKINS); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
    this.U.uSkin.value = tex(skins());
    const n = this.U.uNoise.value = new THREE.DataTexture(noise(), NOISE, NOISE, THREE.RGFormat); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.minFilter = n.magFilter = THREE.LinearFilter; n.needsUpdate = true;
    const a = new THREE.CanvasTexture(drawAtlas()); a.anisotropy = 8; a.minFilter = THREE.LinearMipmapLinearFilter; this.U.uAtlas.value = a;
  }

  /** Weather and time of day; anything left out is the game's usual night rain. */
  drops() { if (this.rainGeo && this.q) this.rainGeo.instanceCount = Math.min(DROPS, Math.round(this.q.rain * this.rain)); }
  setMood({ fog = [.009, .016, .031], fogD = 1, amb = [1, 1, 1], sky = [0, 0, 0], horizon = [0, 0, 0], glow = [1, 1, 1], sun: [az, el, light] = [0, .8, [0, 0, 0]], cloud = [.05, .05, .1], wet = 1, damp = 1, rain = 1, lamps = 1, exposure = 1.5 } = {}) {
    const U = this.U, light01 = Math.max(...light) / 2 - .5; U.uFogC.value.set(...fog); U.uFogD.value = fogD; U.uAmb.value.set(...amb); U.uSky.value.set(...sky); U.uHorizon.value.set(...horizon); U.uGlow.value.set(...glow); U.uSunC.value.set(...light); this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); U.uCloud.value.set(...cloud); U.uShSun.value = Math.min(1, Math.max(0, light01)); U.uLamp.value = lamps; U.uRain.value = wet; U.uDamp.value = damp; U.uDrops.value = Math.min(1, rain); this.rain = rain; this.exposure = exposure; this.drops();
  }
  /** The world in four lists, so each pass walks only its own: what is seen, what only blocks the sun, what only shades the lamps, and the quick depth pass. */
  only(...lists) { for (const k in this.lists) this.lists[k].visible = !lists.length || lists.includes(k); }

  /** Sun shadows of the whole circuit in one sharp picture. While the sun moves the next one is drawn a tile a frame, then the two swap. */
  drawSun(all) {
    const N = 4, S = this.q.sun / N, c = this.sunCam, j = this.sunJob; if (!this.world || !all && !j && this.sunDir.dot(this.U.uSunD.value) > 1 - 1e-7) return;
    if (all || !j) {
      const d = this.sunDir, b = this.area; c.up.set(0, 1, 0); c.position.copy(d); c.lookAt(0, 0, 0); c.position.set(0, 0, 0); c.updateMatrixWorld(); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], p = new THREE.Vector3();
      for (let i = 0; i < 8; i++) { p.set(i & 1 ? b[2] : b[0], i & 2 ? 60 : 0, i & 4 ? b[3] : b[1]).applyMatrix4(c.matrixWorldInverse).toArray().forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); }
      Object.assign(c, { left: lo[0], right: hi[0], bottom: lo[1], top: hi[1], near: -hi[2] - 700, far: -lo[2] + 5 }); c.clearViewOffset(); this.sunJob = { n: 0, dir: d.clone(), m: new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .4996, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse) };
    }
    const job = this.sunJob, t = this.suns[1]; this.only('sun'); t.scissorTest = true;
    do { const x = job.n % N, y = job.n / N | 0; c.setViewOffset(N, N, x, N - 1 - y, 1, 1); t.viewport.set(x * S, y * S, S, S); t.scissor.set(x * S, y * S, S, S); this.gl.setRenderTarget(t); this.gl.clear(); this.gl.render(this.scene, c); } while (++job.n < N * N && all);
    if (job.n === N * N) { this.suns.reverse(); this.U.uSunMap.value = t.depthTexture; this.U.uSunM.value.copy(job.m); this.U.uSunD.value.copy(job.dir); this.sunJob = null; }
    this.only();
  }
  setLight({ col, dir, map }) {
    for (const k of ['uVolC', 'uVolD', 'uMap']) this.U[k].value?.dispose();
    const half = THREE.DataUtils.toHalfFloat, n = col.length / 3, C = new Uint16Array(n * 4), D = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) { const r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2], l = 1 / (r * .3 + g * .5 + b * .2 + 1e-6); C[i * 4] = half(r); C[i * 4 + 1] = half(g); C[i * 4 + 2] = half(b); for (let k = 0; k < 3; k++) D[i * 4 + k] = Math.max(-127, Math.min(127, Math.round(dir[i * 3 + k] * l * 127))); }
    const vol = (d, type, format) => { const t = new THREE.Data3DTexture(d, VOL.nx, VOL.ny, VOL.nz); t.format = THREE.RGBAFormat; t.type = type; t.internalFormat = format; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.U.uVolC.value = vol(C, HALF, 'RGBA16F'); this.U.uVolD.value = vol(D, THREE.ByteType, 'RGBA8_SNORM'); this.cpu = { col, dir };      // light needs range, its direction does not
    const M = new Uint16Array(map.length / 3 * 4); for (let i = 0; i < map.length / 3; i++) for (let k = 0; k < 3; k++) M[i * 4 + k] = half(map[i * 3 + k]);
    const t = new THREE.DataTexture(M, MAP.nx, MAP.nz, THREE.RGBAFormat, HALF); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.U.uMap.value = t;
  }
  /** Main direction of the baked light at a point, for the moving lamp shadow under the car. */
  dominant(x, y, z, out) { const i = Math.floor((x - BOUNDS.x0) / VOL.cell), j = Math.min(VOL.ny - 1, Math.floor(y / VOL.step)), k = Math.floor((z - BOUNDS.z0) / VOL.cell), o = ((k * VOL.ny + j) * VOL.nx + i) * 3, d = this.cpu.dir; return out.set(d[o] || 0, (d[o + 1] || 0) + 1e-3, d[o + 2] || 0).normalize(); }

  /** Starts building every shader in the background; the returned promise settles when they are ready. */
  warm(cam) { const warming = []; for (const m of [this.mVol, this.mCalm, this.mDown, this.mUp, this.mFinal, this.mUpscale, this.mSharpen]) { const q = this.quad.clone(); q.material = m; this.scene.add(q); q.layers.disableAll(); warming.push(q); } return this.gl.compileAsync(this.scene, cam).then(() => this.scene.remove(...warming)); }

  /** A city of one block. It has every material of a real one, so their shaders can compile while the real one is still being built. */
  addSketch() {
    const F = n => new Float32Array(n), dot = { pos: F(9), nor: new Int8Array(12), col: new Uint8Array(12), uv: new Uint16Array(6), idx: new Uint32Array(3) };
    this.addWorld({ beams: [], area: [0, 0, 1, 1], sea: 0, boxes: F(12), signs: F(16), roads: F(16), mesh: { pos: F(9), nor: F(9), uv: F(6), mat: F(6), col: F(9), idx: new Uint32Array(3) }, props: [{ near: dot, far: dot, tiny: dot }] }, true);
  }

  /** Puts a generated city in the scene, replacing the last one. Materials are kept, so nothing recompiles. */
  addWorld(w, sketch) {
    // nothing in the four lists ever moves
    for (const o of this.world ?? []) { o.removeFromParent(); o.geometry.dispose(); } this.world = []; this.beams = w.beams; this.lists ??= Object.fromEntries(['view', 'sun', 'shade', 'first'].map(k => { const g = new THREE.Group(); g.updateMatrixWorld = () => {}; g.still = true; this.scene.add(g); return [k, g]; })); this.area = w.area; this.U.uLand.value.set(...w.land ?? [0, 0, 0], w.open ? 1 : 0); this.U.uSea.value = w.sea; let made = 0; const mats = this.mats ??= [];
    const U = this.U, mat = (v, f, o) => mats[made++] ??= new THREE.ShaderMaterial({ uniforms: U, vertexShader: v, fragmentShader: f, ...o }), add = (g, m, layers, order = 0, o = new THREE.Mesh(g, m)) => { o.frustumCulled = false; o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; o.matrixWorld = this.scene.matrixWorld; o.renderOrder = order; o.layers.disableAll(); layers.forEach(l => o.layers.enable(l)); this.lists[layers[0] === LAYER.sun ? 'sun' : layers[0] === LAYER.propShadow ? 'shade' : order < 0 ? 'first' : 'view'].add(o); this.world.push(o); return o; };
    const all = [LAYER.main, LAYER.mirror, LAYER.cube], cube = new THREE.BoxGeometry(1, 1, 1), depthFS = 'void main() { gl_FragColor = vec4(1.); }';
    const inst = (data, stride, names) => { const g = new THREE.InstancedBufferGeometry(); g.index = cube.index; g.setAttribute('position', cube.attributes.position); g.setAttribute('normal', cube.attributes.normal); const b = new THREE.InstancedInterleavedBuffer(data, stride); names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = data.length / stride; let x = 0, z = 0, r = 0; for (let i = 0; i < data.length; i += stride) { x += data[i]; z += data[i + 2]; } x /= g.instanceCount; z /= g.instanceCount;
      for (let i = 0; i < data.length; i += stride) r = Math.max(r, Math.hypot(data[i] - x, data[i + 1] + data[i + 5], data[i + 2] - z) + Math.hypot(data[i + 4], data[i + 6])); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 0, z), r); return g; };
    const cell = (x, z, size) => { const far = x < -250 || x > 850 || z < -500 || z > 720 ? 4 : 1; return far + ',' + Math.floor(x / size / far) + ',' + Math.floor(z / size / far); };       // skyline towers share bigger blocks
    const blocks = (data, stride, size) => { const m = new Map(); for (let i = 0; i < data.length; i += stride) { const k = cell(data[i], data[i + 2], size); (m.get(k) ?? m.set(k, []).get(k)).push(...data.subarray(i, i + stride)); } return [...m.values()].map(v => new Float32Array(v)); };
    const eye = this.eye = { x: 0, z: 0, full: 0, mid: 0, end: 0, bits: 0, shade: 0 }, many = (g, m, parts, layers, order, choose, near) => add(g, m, layers, order, new Blocks(g, m, parts, eye, choose, near));
    // boxes: a texture holds place, size and colour of each; corners come from the vertex number. Wall units, ledges and pipes are blocks of their own:
    // past a couple of hundred metres they are thinner than a pixel or two and are left out
    const box = w.boxes, count = box.length / 12, wide = 512, data = new Float32Array(wide * 12 * Math.ceil(count / wide)), index = new Uint32Array(count * 36), homes = new Map(); data.set(box); U.uBoxes.value?.dispose(); (U.uBoxes.value = new THREE.DataTexture(data, wide * 3, Math.ceil(count / wide), THREE.RGBAFormat, THREE.FloatType)).needsUpdate = true;
    for (let i = 0; i < count; i++) { const o = i * 12, side = [box[o + 4] * 2, box[o + 5], box[o + 6] * 2].sort((a, c) => a - c), fine = side[1] < .95 && box[o + 7] < 19, k = fine + cell(box[o], box[o + 2], fine ? 70 : 130); (homes.get(k) ?? homes.set(k, { fine, own: [] }).get(k)).own.push(i); }
    let at = 0; const parts = [...homes.values()].map(({ fine, own }) => { const start = at, b = new THREE.Box3(), v = new THREE.Vector3(); for (const i of own) { const o = i * 12, r = Math.hypot(box[o + 4], box[o + 6]); b.expandByPoint(v.set(box[o] - r, box[o + 1], box[o + 2] - r)); b.expandByPoint(v.set(box[o] + r, box[o + 1] + box[o + 5], box[o + 2] + r)); for (let f = 0; f < 6; f++) for (const k of f & 1 ? [0, 1, 3, 0, 3, 2] : [0, 3, 1, 0, 2, 3]) index[at++] = i * 24 + f * 4 + k; } return { fine, ball: b.getBoundingSphere(new THREE.Sphere()), ranges: [[start, at - start]] }; });
    const bg = new THREE.BufferGeometry(); bg.setIndex(new THREE.BufferAttribute(index, 1)); many(bg, mat(S.BOX_VS, S.BOX_FS), parts, all, 1, (p, d) => !p.fine || d < eye.bits ? 0 : -1, true); many(bg, mat(S.BOX_VS, depthFS, { colorWrite: false }), parts.filter(p => !p.fine), [LAYER.main], -1, () => 0, true); many(bg, mat(S.BOX_VS, depthFS, { side: THREE.BackSide }), parts, [LAYER.sun], 0, () => 0);
    const sign = mat(S.SIGN_VS, S.SIGN_FS);
    for (const d of blocks(w.signs, 16, 260)) add(inst(d, 16, ['aPos', 'aDim', 'aUV', 'aTint']), sign, all, 0).frustumCulled = true;
    // barriers, pavements, poles and cables: one set of points, cut into city blocks so a view skips what is behind it
    const m = w.mesh, g = new THREE.BufferGeometry(), order = new Uint32Array(m.idx.length), lots = new Map(); for (const [n, a, k] of [['position', m.pos, 3], ['normal', m.nor, 3], ['uv', m.uv, 2], ['aMat', m.mat, 2], ['aCol', m.col, 3]]) g.setAttribute(n, new THREE.BufferAttribute(a, k)); g.setIndex(new THREE.BufferAttribute(order, 1));
    for (let i = 0; i < m.idx.length; i += 3) { const v = m.idx[i] * 3, k = cell(m.pos[v], m.pos[v + 2], 130); (lots.get(k) ?? lots.set(k, []).get(k)).push(m.idx[i], m.idx[i + 1], m.idx[i + 2]); }
    at = 0; const walls = [...lots.values()].map(idx => { const b = new THREE.Box3(), v = new THREE.Vector3(), start = at; order.set(idx, at); at += idx.length; for (const i of idx) b.expandByPoint(v.fromArray(m.pos, i * 3)); return { ball: b.getBoundingSphere(new THREE.Sphere()), ranges: [[start, idx.length]] }; });
    many(g, mat(S.MESH_VS, S.MESH_FS, { side: THREE.DoubleSide }), walls, all, 0, () => 0); many(g, mat(S.MESH_VS, depthFS, { side: THREE.DoubleSide }), walls, [LAYER.sun], 0, () => 0);
    // road ribbon plus one large sheet for everything beyond it
    const n = w.roads.length / 4, P = [], Ln = [], I = []; for (let i = 0; i < n; i++) { P.push(w.roads[i * 4], 0, w.roads[i * 4 + 1]); Ln.push(w.roads[i * 4 + 2], w.roads[i * 4 + 3]); } for (let i = 0; i < n - 2; i += 2) I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    P.push(-1500, -.03, -1700, 2100, -.03, -1700, -1500, -.03, 1900, 2100, -.03, 1900); for (let i = 0; i < 4; i++) Ln.push(99, 99); I.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('aLane', new THREE.Float32BufferAttribute(Ln, 2)); r.setIndex(I); add(r, mat(S.ROAD_VS, S.ROAD_FS, { side: THREE.DoubleSide }), [LAYER.main, LAYER.cube], 2);
    add(new THREE.SphereGeometry(1, 32, 24), mat(S.SKY_VS, S.SKY_FS, { side: THREE.BackSide, depthWrite: false }), all, 4).material.side = THREE.DoubleSide;
    const strip = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), quad = () => { const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(strip, 3)); q.setIndex([0, 1, 2, 1, 3, 2]); return q; };
    const addBlend = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const q = this.rainGeo = quad(); q.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: DROPS * 3 }, Math.random), 3)); add(q, mat(noFrag(S.RAIN_VS), S.RAIN_FS, { ...addBlend, blendDst: THREE.OneFactor }), [LAYER.main], 8);
    const pf = this.puffs = new THREE.InstancedBufferGeometry(); pf.index = cube.index; pf.setAttribute('position', cube.attributes.position); pf.setAttribute('normal', cube.attributes.normal); this.puffP = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage); this.puffQ = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage); pf.setAttribute('aP', this.puffP); pf.setAttribute('aQ', this.puffQ); pf.instanceCount = 0; add(pf, mat(noFrag(S.PUFF_VS), S.PUFF_FS), [LAYER.main, LAYER.mirror], 1);
    // trees, people and props, one mesh per city block; then clouds and air traffic, which move by themselves
    const models = w.props.flatMap(p => [p.near, p.far, p.tiny]), size = k => models.reduce((n, b) => n + b[k].length, 0), all1 = { pos: new Float32Array(size('pos')), nor: new Int8Array(size('nor')), col: new Uint8Array(size('col')), uv: new Uint16Array(size('uv')), idx: new Uint32Array(size('idx')) }; let points = 0; at = 0;
    const street = w.props.map(p => { const ranges = [p.near, p.far, p.tiny].map(b => { for (const [k, n] of [['pos', 3], ['nor', 4], ['col', 4], ['uv', 2]]) all1[k].set(b[k], points * n); for (let i = 0; i < b.idx.length; i++) all1.idx[at + i] = b.idx[i] + points; points += b.pos.length / 3; at += b.idx.length; return [at - b.idx.length, b.idx.length]; }), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.near.pos, 3)); g.computeBoundingSphere(); g.boundingSphere.radius += 1; return { ball: g.boundingSphere, ranges }; });
    const vg = blockGeo(all1); many(vg, mat(S.VOX_VS, S.VOX_FS), street, all, .5, (p, d) => d < eye.full ? 0 : d < eye.mid ? 1 : -1, true); many(vg, mat(S.VOX_VS, S.VOX_FS, { defines: { FAR: 1 } }), street, all, .5, (p, d) => d >= eye.mid && d < eye.end ? 2 : -1); many(vg, mat(S.VOX_VS, depthFS, { side: THREE.BackSide }), street, [LAYER.propShadow], 0, (p, d) => d < eye.shade ? 0 : -1);
    const fly = (m, rows, defines, layers) => { const g = blockGeo(m, THREE.InstancedBufferGeometry); g.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array(rows.flatMap(r => r.slice(0, 4))), 4)); g.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(rows.flatMap(r => r.slice(4))), 4)); g.instanceCount = rows.length; add(g, mat(S.VOX_VS, defines.CLOUD ? S.VOX_FS.replace('uniform vec3 uPaint', 'uniform vec3 uCloud, uPaint') : S.VOX_FS, { defines }), layers, 1); };
    let n0 = 3; const rnd = () => (n0 = n0 * 16807 % 2147483647) / 2147483647;
    SKY.cloud().forEach(m => fly(m, Array.from({ length: 9 }, () => { const a = rnd() * 6.283, d = 350 + rnd() * 1300; return [300 + Math.cos(a) * d, 250 + rnd() * 190, 105 + Math.sin(a) * d, 1.2, 3 + rnd() * 2, 2600, .7 + rnd() * .8, rnd()]; }), { FLY: 1, CLOUD: 1 }, [LAYER.main, LAYER.mirror]));
    SKY.hover().forEach((m, i) => fly(m, Array.from({ length: 16 }, () => [[-60, 180, 420, 640][Math.floor(rnd() * 4)] + rnd() * 9, 34 + Math.floor(rnd() * 3) * 9 + rnd() * 2, 100, rnd() < .5 ? 0 : Math.PI, 16 + rnd() * 12, 1300, 1, rnd()]).map((r, k) => k % 2 ? [300, r[1] + 4, [-250, -40, 240, 470][k >> 1 & 3] + rnd() * 9, r[3] + Math.PI / 2, ...r.slice(4)] : r), { FLY: 1 }, [LAYER.main]));
    this.sunJob = null; if (this.suns && !sketch) this.drawSun(true);
  }

  setQuality(name) { this.q = QUALITY[name]; this.qName = name; this.scale = 1; for (const t of Object.values(this.rt ?? {})) t?.dispose?.(); this.cubeCam?.renderTarget.dispose(); for (const t of [this.shL, this.shH, ...this.suns ?? []]) { t?.depthTexture.dispose(); t?.dispose(); } this.rt = null;
    const c = new THREE.WebGLCubeRenderTarget(this.q.cube, { ...this.small, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cubeCam = new THREE.CubeCamera(.6, 450, c); this.cubeCam.children.forEach(k => k.layers.set(LAYER.cube)); this.cubeReady = false;
    const sh = (n, type) => { const t = new THREE.WebGLRenderTarget(n, n, { format: THREE.RedFormat, generateMipmaps: false, depthTexture: new THREE.DepthTexture(n, n, type) }), d = t.depthTexture; d.minFilter = d.magFilter = THREE.LinearFilter; d.compareFunction = THREE.LessEqualCompare; return t; };      // the graphics chip compares and smooths four texels in one read
    this.U.uShL.value = (this.shL = sh(this.q.shadow, THREE.UnsignedIntType)).depthTexture; this.U.uShH.value = (this.shH = sh(this.q.shadow, THREE.UnsignedIntType)).depthTexture; this.suns = [0, 1].map(() => sh(this.q.sun, THREE.UnsignedShortType)); this.sunJob = null; this.drawSun(true);
    this.drops(); this.U.uTaps.value = this.q.msaa ? 9 : 5; this.resize(); }

  resize() {
    const full = Math.min(devicePixelRatio || 1, 2), dpr = Math.min(full, this.q.dpr), W = Math.max(2, innerWidth), H = Math.max(2, innerHeight); this.gl.setPixelRatio(full); this.gl.setSize(W, H, false); const [cw, ch] = [this.gl.domElement.width, this.gl.domElement.height];
    const w = this.w = Math.max(2, Math.round(W * dpr * this.scale)), h = this.h = Math.max(2, Math.round(H * dpr * this.scale)); if (this.rt) for (const t of [this.rt.main, this.rt.mirror, this.rt.vol, this.rt.calm, this.rt.ldr, this.rt.up, ...this.rt.bloom]) t?.dispose();
    const mk = (a, b, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(a)), Math.max(1, Math.round(b)), { type: HALF, depthBuffer: false, ...o });
    const { small } = this;
    this.rt = { main: mk(w, h, { ...small, depthBuffer: true, samples: this.q.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), mirror: mk(w * this.q.mirror, h * this.q.mirror, { ...small, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), vol: mk(w * this.q.fog, h * this.q.fog), calm: mk(w * this.q.fog, h * this.q.fog), ldr: mk(w, h, { type: THREE.UnsignedByteType }), up: w < cw - 1 ? mk(cw, ch, { type: THREE.UnsignedByteType }) : null, bloom: [] };
    for (let i = 0, a = w / 2, b = h / 2; i < 7 && Math.min(a, b) > 4; i++, a /= 2, b /= 2) this.rt.bloom.push(mk(a, b, small)); this.U.uRes.value.set(w, h); this.mFinal.uniforms.uFogRes.value.set(this.rt.vol.width, this.rt.vol.height);
  }

  /** The nearest lamps ahead light up the air. The furthest one fades out, so none appears or goes at once. */
  pickBeams(cam) {
    const { x, y, z } = cam.position, f = cam.getWorldDirection(this.tmp), u = this.mVol.uniforms, N = S.BEAMS, near = this.near ??= [], far = this.far ??= new Float64Array(N + 1); let n = 0;
    for (const b of this.beams) { const dx = b.p[0] - x, dy = b.p[1] - y, dz = b.p[2] - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d >= 160 || dx * f.x + dz * f.z <= -b.p[3] || n > N && d >= far[N]) continue; let i = n > N ? N : n++; for (; i && far[i - 1] > d; i--) { far[i] = far[i - 1]; near[i] = near[i - 1]; } far[i] = d; near[i] = b; }
    const end = n > N ? far[N] : 160;
    for (let i = 0; i < N; i++) { const b = i < n ? near[i] : null, d = far[i]; u.uBeamC.value[i].w = b ? Math.min(1, (end - d) / (end * .25)) : 0; if (b) { u.uBeamP.value[i].fromArray(b.p); u.uBeamD.value[i].fromArray(b.d); u.uBeamC.value[i].set(...b.c, u.uBeamC.value[i].w); } }
  }

  /** Switches off, for the views from the camera, rivals whose light (the shader's own reach) cannot be in them; returns those to switch on again. The height covers the street and its mirror image. */
  cullCars(cam) {
    const off = [], box = this.reach ??= new THREE.Box3(), v = this.tmp; seen.setFromProjectionMatrix(toClip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (let i = 1; i < S.NCARS; i++) { const a = this.U.uCarA.value[i], b = this.U.uCarB.value[i]; if (b.w < .5) continue; box.makeEmpty(); for (const s of [-16, 90]) for (const t of [-30, 30]) box.expandByPoint(v.set(a.x + a.z * s - a.w * t, 0, a.y + a.w * s + a.z * t)); box.min.y = -60; box.max.y = 60; if (!seen.intersectsBox(box)) { b.w = 0; off.push(b); } }
    return off;
  }

  blit(mat, target, clear = false) { this.quad.material = mat; this.gl.setRenderTarget(target); if (clear) this.gl.clear(); this.gl.render(this.quadScene, this.quadCam); }

  /** hero: physics car the reflections and shadows follow. fx: { wet, fade } */
  render(cam, hero, dt, fx) {
    const { gl, scene, U, q, rt } = this, V = this.tmp ??= new THREE.Vector3(); gl.info.reset(); this.frame++; cam.updateMatrixWorld(); scene.matrixWorldAutoUpdate = true; scene.updateMatrixWorld(true); scene.matrixWorldAutoUpdate = false;   // once a frame, not once a view
    const see = (c, target, face = 0) => { gl.setRenderTarget(target, face); gl.clear(); gl.render(scene, c); };
    const detail = (x, z, full, mid, end, bits) => Object.assign(this.eye, { x, z, full, mid, end, bits, shade: 40 });       // full blocks up close, then blocks twice and four times the size
    // 1. shadows: one from the strongest street light around the car, one from its own headlights
    detail(hero.x, hero.z);
    U.uShade.value = 0; this.drawSun(); this.only('shade');
    if (U.uShSun.value > .5) V.copy(U.uSunD.value); else { this.dominant(hero.x, 2, hero.z, V); V.y = Math.max(V.y, .45); } this.lightDir.lerp(V.normalize(), 1 - Math.exp(-dt * 7)).normalize();
    const L = this.shCamL; L.position.set(hero.x, 0, hero.z).addScaledVector(this.lightDir, 35); L.up.set(0, 0, 1); L.lookAt(hero.x, 0, hero.z); L.updateMatrixWorld(); U.uShSun.value > .5 ? L.layers.disable(LAYER.propShadow) : L.layers.enable(LAYER.propShadow); see(L, this.shL); U.uShLM.value.multiplyMatrices(L.projectionMatrix, L.matrixWorldInverse); U.uShLD.value.copy(this.lightDir);
    const sx = Math.sin(hero.yaw), cz = Math.cos(hero.yaw), H = this.shCamH; U.uShHead.value = U.uCarB.value[0].z > .02 ? 1 : 0; if (U.uShHead.value) { H.position.set(hero.x + sx * 2.1, .66, hero.z + cz * 2.1); H.lookAt(hero.x + sx * 12, .3, hero.z + cz * 12); H.updateMatrixWorld(); see(H, this.shH); U.uShHM.value.multiplyMatrices(H.projectionMatrix, H.matrixWorldInverse); }
    // 2. live cube map around the car, a face or two per frame
    this.only('view'); U.uEnv.value = this.none.cube; U.uPass.value = 2; const cc = this.cubeCam; cc.position.set(hero.x, 1.15, hero.z); U.uCamP.value.copy(cc.position); cc.updateMatrixWorld(); detail(hero.x, hero.z, -99, 35, 80, 25);
    if (!this.cubeReady) { cc.update(gl, scene); this.cubeReady = true; } else for (let i = 0; i < q.faces - (q.lazy && this.frame % 2 ? 1 : 0); i++) { const f = this.face = ((this.face ?? -1) + 1) % 6; see(cc.children[f], cc.renderTarget, f); }
    U.uEnv.value = cc.renderTarget.texture; const unseen = this.cullCars(cam);      // after the cube, which looks every way
    // 3. the street upside down, for the wet road
    U.uPass.value = 1; U.uMir.value = -1; upsideDown(scene); U.uCamP.value.copy(cam.position); U.uCamP.value.y *= -1; cam.layers.set(LAYER.mirror); detail(cam.position.x, cam.position.z, 20, 90, 170, 80);
    // only the part below the horizon: the road never shows more than that
    const top = Math.ceil(rt.mirror.height * Math.min(1, .5 - .5 * cam.getWorldDirection(V).y / Math.max(.2, Math.hypot(V.x, V.z)) / Math.tan(cam.fov * Math.PI / 360) + .14)); rt.mirror.scissorTest = true; rt.mirror.scissor.set(0, 0, rt.mirror.width, top); see(cam, rt.mirror); upsideDown(scene); U.uMir.value = 1;
    // 4. the real view
    this.only('view', 'first'); U.uPass.value = 0; U.uShade.value = 1; U.uMirror.value = rt.mirror.texture; U.uCamP.value.copy(cam.position); cam.layers.set(LAYER.main); detail(cam.position.x, cam.position.z, 75, 200, 1e9, 190); see(cam, rt.main);
    // 5. fog
    this.mVol.uniforms.uInvVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    this.mVol.uniforms.uDepth.value = rt.main.depthTexture; this.mVol.uniforms.uSteps.value = q.steps; this.pickBeams(cam); this.blit(this.mVol, rt.vol);
    const m = this.mCalm.uniforms; m.uTex.value = rt.vol.texture; m.uDepth.value = rt.main.depthTexture; m.uPx.value.set(1 / rt.vol.width, 1 / rt.vol.height); m.uNear.value = cam.near; m.uFar.value = cam.far; this.blit(this.mCalm, rt.calm);
    // 6. bloom
    let src = rt.main; rt.bloom.forEach((t, i) => { const d = this.mDown.uniforms; d.uTex.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; d.uFloor.value = this.floor; this.blit(this.mDown, t); src = t; });
    for (let i = rt.bloom.length - 1; i > 0; i--) { const d = this.mUp.uniforms; d.uTex.value = rt.bloom[i].texture; d.uPx.value.set(1 / rt.bloom[i].width, 1 / rt.bloom[i].height); d.uGain.value = .95; this.blit(this.mUp, rt.bloom[i - 1]); }
    // 7. fog, glow, lens and tone map; 8. up to screen size when drawn smaller; 9. sharpen
    const n = this.mFinal.uniforms; n.uTex.value = rt.main.texture; n.uBloom.value = rt.bloom[0].texture; n.uFog.value = rt.calm.texture; n.uDepth.value = rt.main.depthTexture; n.uNear.value = cam.near; n.uFar.value = cam.far; n.uWet.value = fx.wet; n.uFade.value = fx.fade; n.uExposure.value = this.exposure; n.uGlowAmt.value = this.glow; this.blit(this.mFinal, rt.ldr);
    if (rt.up) { this.mUpscale.uniforms.uTex.value = rt.ldr.texture; this.blit(this.mUpscale, rt.up); } const e = this.mSharpen.uniforms; e.uTex.value = (rt.up ?? rt.ldr).texture; e.uSharp.value = rt.up ? .85 : .45; this.blit(this.mSharpen, null);
    for (const b of unseen) b.w = 1;
  }
}
