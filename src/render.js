// The frame: shadows, live reflections, mirrored street, HDR scene, volumetric fog, motion blur, bloom, tone map, antialias.
import * as THREE from 'three';
import * as S from './shaders.js';
import { VOL, MAP, BOUNDS } from './world.js';
import { drawAtlas } from './signs.js';
import { LAYER, blocks as blockGeo } from './cars.js';
import { skins, TEX, SKINS, noise, NOISE } from './skins.js';
import { SKY } from './props.js';

export const QUALITY = {
  Ultra: { dpr: 2, msaa: 4, steps: 40, fog: .5, mirror: .75, cube: 256, faces: 2, shadow: 2048, rain: 9000, blur: 1, min: .6 },
  High: { dpr: 1.5, msaa: 4, steps: 22, fog: .4, mirror: .5, cube: 128, faces: 1, shadow: 1024, rain: 5500, blur: 1, min: .66 },
  Medium: { dpr: 1, msaa: 0, steps: 12, fog: .34, mirror: .4, cube: 128, faces: 1, shadow: 1024, rain: 2500, blur: 0, lazy: 1, min: .6 },
};
export const PUFFS = 700;
const HALF = THREE.HalfFloatType, u = value => ({ value });
const noFrag = s => s.replaceAll('gl_FragCoord.xy', 'vec2(0.)').replace(/\b(dFdx|dFdy|fwidth)\(/g, '0. * (');       // shared GLSL also runs in vertex shaders

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.autoClear = false; gl.info.autoReset = false; this.scene = new THREE.Scene(); this.scale = 1; this.frame = 0;
    const flat = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); flat.needsUpdate = true;
    const cube = new THREE.WebGLCubeRenderTarget(1); this.none = { flat, cube: cube.texture };
    this.U = { uVolC: u(null), uVolD: u(null), uAlb: u(null), uNR: u(null), uNoise: u(null), uEnv: u(cube.texture), uShL: u(flat), uShH: u(flat), uShLM: u(new THREE.Matrix4()), uShHM: u(new THREE.Matrix4()), uShLD: u(new THREE.Vector3(0, 1, 0)), uCamP: u(new THREE.Vector3()), uTime: u(0), uPass: u(0), uShade: u(0), uMir: u(1),
      uCarA: u(Array.from({ length: S.NCARS }, () => new THREE.Vector4())), uCarB: u(Array.from({ length: S.NCARS }, () => new THREE.Vector4())), uAtlas: u(null), uMap: u(null), uMirror: u(flat), uTaps: u(9), uRes: u(new THREE.Vector2(1, 1)), uLap: u(0), uRain: u(1), uVel: u(new THREE.Vector3()), uAmt: u(1), uRight: u(new THREE.Vector3()), uUp: u(new THREE.Vector3()), uFogC: u(new THREE.Vector3()), uFogD: u(1), uAmb: u(new THREE.Vector3()), uSky: u(new THREE.Vector3()), uHorizon: u(new THREE.Vector3()), uGlow: u(new THREE.Vector3()), uDamp: u(1), uDrops: u(1), uSunC: u(new THREE.Vector3()), uSunD: u(new THREE.Vector3(0, 1, 0)), uShadeMap: u(flat), uShSun: u(0), uLamp: u(1), uCloud: u(new THREE.Vector3()), uPaint: u(new THREE.Vector3(1, 1, 1)), uAccent: u(new THREE.Vector3(1, 1, 1)), uBrake: u(0), uHead: u(1), uMask: u(1) }; this.setMood();
    this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); this.quad.frustumCulled = false; this.quadScene = new THREE.Scene().add(this.quad); this.quadCam = new THREE.Camera();
    const pass = (fs, un) => new THREE.ShaderMaterial({ vertexShader: S.FS_VS, fragmentShader: fs, uniforms: un, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.mVol = pass(S.VOLUME_FS, { ...this.U, uDepth: u(null), uInvVP: u(new THREE.Matrix4()), uSteps: u(32), uFrame: u(0) });
    this.mMerge = pass(S.MERGE_FS, { uTex: u(null), uFog: u(null), uDepth: u(null), uReproj: u(new THREE.Matrix4()), uFogPx: u(new THREE.Vector2()), uBlur: u(0), uNear: u(.15), uFar: u(3000) });
    this.mDown = pass(S.DOWN_FS, { uTex: u(null), uPx: u(new THREE.Vector2()), uFirst: u(0) }); this.mUp = pass(S.UP_FS, { uTex: u(null), uPx: u(new THREE.Vector2()), uGain: u(1) }); this.mUp.blending = THREE.AdditiveBlending; this.mUp.transparent = true;
    this.mFinal = pass(S.FINAL_FS, { uTex: u(null), uBloom: u(null), uTime: this.U.uTime, uSpeed: u(0), uExposure: u(1.5), uWet: u(1), uFade: u(1), uRes: this.U.uRes }); this.mAA = pass(S.FXAA_FS, { uTex: u(null), uPx: u(new THREE.Vector2()) });
    this.shCamL = new THREE.OrthographicCamera(-13, 13, 13, -13, 1, 70); this.shCamL.layers.set(LAYER.carShadow); this.shCamL.layers.enable(LAYER.heroShadow); this.shCamL.layers.enable(LAYER.cityShadow);
    this.shCamH = new THREE.PerspectiveCamera(66, 1.6, .4, 75); this.shCamH.layers.set(LAYER.carShadow); this.shCamH.layers.enable(LAYER.cityShadow);
    this.prevVP = new THREE.Matrix4(); this.lightDir = new THREE.Vector3(0, 1, 0);
  }

  textures() {
    const { alb, nr } = skins(), tex = d => { const t = new THREE.DataArrayTexture(d, TEX, TEX, SKINS); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
    this.U.uAlb.value = tex(alb); this.U.uNR.value = tex(nr);
    const n = this.U.uNoise.value = new THREE.DataTexture(noise(), NOISE, NOISE, THREE.RGFormat); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.minFilter = n.magFilter = THREE.LinearFilter; n.needsUpdate = true;
    const a = new THREE.CanvasTexture(drawAtlas()); a.anisotropy = 8; a.minFilter = THREE.LinearMipmapLinearFilter; this.U.uAtlas.value = a;
  }

  /** Weather and time of day; anything left out is the game's usual night rain. */
  drops() { if (this.rainGeo && this.q) this.rainGeo.instanceCount = Math.min(9000, Math.round(this.q.rain * this.rain)); }   // the picture has 9000 streaks to draw from
  setMood({ fog = [.009, .016, .031], fogD = 1, amb = [1, 1, 1], sky = [0, 0, 0], horizon = [0, 0, 0], glow = [1, 1, 1], sun: [az, el, light] = [0, .8, [0, 0, 0]], cloud = [.05, .05, .1], wet = 1, damp = 1, rain = 1, lamps = 1, exposure = 1.5 } = {}) {
    const U = this.U; U.uFogC.value.set(...fog); U.uFogD.value = fogD; U.uAmb.value.set(...amb); U.uSky.value.set(...sky); U.uHorizon.value.set(...horizon); U.uGlow.value.set(...glow); U.uSunC.value.set(...light); U.uSunD.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); U.uCloud.value.set(...cloud); U.uShSun.value = light[0] > 2 ? 1 : 0; U.uLamp.value = lamps; U.uRain.value = wet; U.uDamp.value = damp; U.uDrops.value = Math.min(1, rain); this.rain = rain; this.exposure = exposure; this.drops();
  }
  setShade(shade) { this.U.uShadeMap.value.dispose?.(); const d = new Uint16Array(shade.length); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(shade[i]); const t = new THREE.DataTexture(d, MAP.nx, MAP.nz, THREE.RedFormat, HALF); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.U.uShadeMap.value = t; }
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
  warm(cam) { const warming = []; for (const m of [this.mVol, this.mMerge, this.mDown, this.mUp, this.mFinal, this.mAA]) { const q = this.quad.clone(); q.material = m; this.scene.add(q); q.layers.disableAll(); warming.push(q); } return this.gl.compileAsync(this.scene, cam).then(() => this.scene.remove(...warming)); }

  /** Puts a generated city in the scene, replacing the last one. Materials are kept, so nothing recompiles. */
  addWorld(w) {
    for (const o of this.world ?? []) { this.scene.remove(o); o.geometry.dispose(); } this.world = []; let made = 0; const mats = this.mats ??= [];
    const U = this.U, mat = (v, f, o) => mats[made++] ??= new THREE.ShaderMaterial({ uniforms: U, vertexShader: v, fragmentShader: f, ...o }), add = (g, m, layers, order = 0) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; o.matrixWorld = this.scene.matrixWorld; o.renderOrder = order; o.layers.disableAll(); layers.forEach(l => o.layers.enable(l)); this.scene.add(o); this.world.push(o); return o; };
    const all = [LAYER.main, LAYER.mirror, LAYER.cube], cube = new THREE.BoxGeometry(1, 1, 1), depthFS = 'void main() { gl_FragColor = vec4(1.); }';
    const inst = (data, stride, names) => { const g = new THREE.InstancedBufferGeometry(); g.index = cube.index; g.setAttribute('position', cube.attributes.position); g.setAttribute('normal', cube.attributes.normal); const b = new THREE.InstancedInterleavedBuffer(data, stride); names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = data.length / stride; let x = 0, z = 0, r = 0; for (let i = 0; i < data.length; i += stride) { x += data[i]; z += data[i + 2]; } x /= g.instanceCount; z /= g.instanceCount;
      for (let i = 0; i < data.length; i += stride) r = Math.max(r, Math.hypot(data[i] - x, data[i + 1] + data[i + 5], data[i + 2] - z) + Math.hypot(data[i + 4], data[i + 6])); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 0, z), r); return g; };
    // city blocks: each view draws only the ones it can see, nearest first
    const blocks = (data, stride, size) => { const m = new Map(); for (let i = 0; i < data.length; i += stride) { const far = data[i] < -250 || data[i] > 850 || data[i + 2] < -500 || data[i + 2] > 720 ? 4 : 1, k = far + ',' + Math.floor(data[i] / size / far) + ',' + Math.floor(data[i + 2] / size / far);   // skyline towers share bigger blocks: fewer draws, same picture
      (m.get(k) ?? m.set(k, []).get(k)).push(...data.subarray(i, i + stride)); } return [...m.values()].map(v => new Float32Array(v)); };
    const face = mat(S.BOX_VS, S.BOX_FS), early = mat(S.BOX_VS, depthFS, { colorWrite: false }), solid = mat(S.BOX_VS, depthFS), sign = mat(S.SIGN_VS, S.SIGN_FS);
    for (const d of blocks(w.boxes, 12, 130)) { const g = inst(d, 12, ['aPos', 'aDim', 'aTint']); add(g, face, all, 1).frustumCulled = true; add(g, early, [LAYER.main], -1).frustumCulled = true; add(g, solid, [LAYER.cityShadow]).frustumCulled = true; }
    for (const d of blocks(w.signs, 16, 260)) add(inst(d, 16, ['aPos', 'aDim', 'aUV', 'aTint']), sign, all, 0).frustumCulled = true;
    const g = new THREE.BufferGeometry(), m = w.mesh, at = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(a, k)); at('position', m.pos, 3); at('normal', m.nor, 3); at('uv', m.uv, 2); at('aMat', m.mat, 2); at('aCol', m.col, 3); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); add(g, mat(S.MESH_VS, S.MESH_FS, { side: THREE.DoubleSide }), all, 0);
    // road ribbon plus one large sheet for everything beyond it
    const n = w.roads.length / 4, P = [], Ln = [], I = []; for (let i = 0; i < n; i++) { P.push(w.roads[i * 4], 0, w.roads[i * 4 + 1]); Ln.push(w.roads[i * 4 + 2], w.roads[i * 4 + 3]); } for (let i = 0; i < n - 2; i += 2) I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    P.push(-1500, -.03, -1700, 2100, -.03, -1700, -1500, -.03, 1900, 2100, -.03, 1900); for (let i = 0; i < 4; i++) Ln.push(99, 99); I.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('aLane', new THREE.Float32BufferAttribute(Ln, 2)); r.setIndex(I); add(r, mat(S.ROAD_VS, S.ROAD_FS, { side: THREE.DoubleSide }), [LAYER.main, LAYER.cube], 2);
    add(new THREE.SphereGeometry(1, 32, 24), mat(S.SKY_VS, S.SKY_FS, { side: THREE.BackSide, depthWrite: false }), all, 4).material.side = THREE.DoubleSide;
    const strip = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), quad = () => { const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(strip, 3)); q.setIndex([0, 1, 2, 1, 3, 2]); return q; };
    const addBlend = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const q = this.rainGeo = quad(); q.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: 27000 }, Math.random), 3)); add(q, mat(noFrag(S.RAIN_VS), S.RAIN_FS, { ...addBlend, blendDst: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }), [LAYER.main], 8);
    const pf = this.puffs = new THREE.InstancedBufferGeometry(); pf.index = cube.index; pf.setAttribute('position', cube.attributes.position); pf.setAttribute('normal', cube.attributes.normal); this.puffP = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage); this.puffQ = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage); pf.setAttribute('aP', this.puffP); pf.setAttribute('aQ', this.puffQ); pf.instanceCount = 0; add(pf, mat(noFrag(S.PUFF_VS), S.PUFF_FS), [LAYER.main, LAYER.mirror], 1);
    // trees, people and props, one mesh per city block; then clouds and air traffic, which move by themselves
    const vox = mat(S.VOX_VS, S.VOX_FS), voxDepth = mat(S.VOX_VS, depthFS); this.props = w.props.map(p => { const [near, far] = [p.near, p.far].map(b => { const m = add(blockGeo(b), vox, all, 1); m.frustumCulled = true; return m; }); add(near.geometry, voxDepth, [LAYER.cityShadow]).frustumCulled = true; return { near, far, ball: near.geometry.boundingSphere }; });
    const fly = (m, rows, defines, layers) => { const g = blockGeo(m, THREE.InstancedBufferGeometry); g.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array(rows.flatMap(r => r.slice(0, 4))), 4)); g.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(rows.flatMap(r => r.slice(4))), 4)); g.instanceCount = rows.length; add(g, mat(S.VOX_VS, defines.CLOUD ? S.VOX_FS.replace('uniform vec3 uPaint', 'uniform vec3 uCloud, uPaint') : S.VOX_FS, { defines }), layers, 1); };
    let n0 = 3; const rnd = () => (n0 = n0 * 16807 % 2147483647) / 2147483647;
    SKY.cloud().forEach(m => fly(m, Array.from({ length: 9 }, () => { const a = rnd() * 6.283, d = 350 + rnd() * 1300; return [300 + Math.cos(a) * d, 250 + rnd() * 190, 105 + Math.sin(a) * d, 1.2, 3 + rnd() * 2, 2600, .7 + rnd() * .8, rnd()]; }), { FLY: 1, CLOUD: 1 }, [LAYER.main, LAYER.mirror, LAYER.cube]));
    SKY.hover().forEach((m, i) => fly(m, Array.from({ length: 16 }, () => [[-60, 180, 420, 640][Math.floor(rnd() * 4)] + rnd() * 9, 34 + Math.floor(rnd() * 3) * 9 + rnd() * 2, 100, rnd() < .5 ? 0 : Math.PI, 16 + rnd() * 12, 1300, 1, rnd()]).map((r, k) => k % 2 ? [300, r[1] + 4, [-250, -40, 240, 470][k >> 1 & 3] + rnd() * 9, r[3] + Math.PI / 2, ...r.slice(4)] : r), { FLY: 1 }, [LAYER.main]));
  }

  setQuality(name) { this.q = QUALITY[name]; this.qName = name; this.scale = 1; for (const t of Object.values(this.rt ?? {})) t.dispose?.(); this.cubeCam?.renderTarget.dispose(); this.shL?.dispose(); this.shH?.dispose(); this.rt = null;
    const c = new THREE.WebGLCubeRenderTarget(this.q.cube, { type: HALF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cubeCam = new THREE.CubeCamera(.6, 450, c); this.cubeCam.children.forEach(k => k.layers.set(LAYER.cube)); this.cubeReady = false;
    const sh = (w, h) => { const t = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); t.texture.minFilter = THREE.NearestFilter; t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter; return t; }; this.shL = sh(this.q.shadow, this.q.shadow); this.shH = sh(this.q.shadow, this.q.shadow);
    this.drops(); this.U.uTaps.value = this.q.msaa ? 9 : 5; this.resize(); }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, this.q.dpr), W = Math.max(2, innerWidth), H = Math.max(2, innerHeight); this.gl.setPixelRatio(dpr); this.gl.setSize(W, H, false);
    const w = this.w = Math.max(2, Math.round(W * dpr * this.scale)), h = this.h = Math.max(2, Math.round(H * dpr * this.scale)); if (this.rt) for (const t of [this.rt.main, this.rt.mirror, this.rt.vol, this.rt.merge, this.rt.ldr, ...this.rt.bloom]) t.dispose();
    const mk = (a, b, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(a)), Math.max(1, Math.round(b)), { type: HALF, depthBuffer: false, ...o });
    const small = this.gl.extensions.has('EXT_color_buffer_float') ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, internalFormat: 'R11F_G11F_B10F' } : {};      // bright colours in half the memory, for pictures that need no alpha
    this.rt = { main: mk(w, h, { depthBuffer: true, samples: this.q.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), mirror: mk(w * this.q.mirror, h * this.q.mirror, { ...small, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), vol: mk(w * this.q.fog, h * this.q.fog), merge: mk(w, h), ldr: mk(w, h, { type: THREE.UnsignedByteType }), bloom: [] };
    for (let i = 0, a = w / 2, b = h / 2; i < 7 && Math.min(a, b) > 4; i++, a /= 2, b /= 2) this.rt.bloom.push(mk(a, b, small)); this.U.uRes.value.set(w, h); this.fresh = true;
  }

  blit(mat, target, clear = false) { this.quad.material = mat; this.gl.setRenderTarget(target); if (clear) this.gl.clear(); this.gl.render(this.quadScene, this.quadCam); }

  /** hero: physics car the reflections and shadows follow. fx: { speed01, wet, fade, blur, exposure } */
  render(cam, hero, dt, fx) {
    const { gl, scene, U, q, rt } = this, V = this.tmp ??= new THREE.Vector3(); gl.info.reset(); this.frame++; cam.updateMatrixWorld(); const place = () => { scene.matrixWorldAutoUpdate = true; scene.updateMatrixWorld(true); scene.matrixWorldAutoUpdate = false; }; place();   // once per flip, not once per view
    const see = (c, target, face = 0) => { gl.setRenderTarget(target, face); gl.clear(); gl.render(scene, c); };
    const detail = (x, z, full, end) => { for (const p of this.props) { const d = Math.hypot(p.ball.center.x - x, p.ball.center.z - z) - p.ball.radius; p.near.visible = d < full; p.far.visible = d >= full && d < end; } };       // full blocks up close, blocks twice the size beyond
    U.uRight.value.setFromMatrixColumn(cam.matrixWorld, 0); U.uUp.value.setFromMatrixColumn(cam.matrixWorld, 1);
    // 1. shadows: one from the strongest street light around the car, one from its own headlights
    U.uShL.value = U.uShH.value = this.none.flat; U.uShade.value = 0;
    if (U.uShSun.value) V.copy(U.uSunD.value); else { this.dominant(hero.x, 2, hero.z, V); V.y = Math.max(V.y, .45); } this.lightDir.lerp(V.normalize(), 1 - Math.exp(-dt * 7)).normalize();
    const L = this.shCamL; L.position.set(hero.x, 0, hero.z).addScaledVector(this.lightDir, 35); L.up.set(0, 0, 1); L.lookAt(hero.x, 0, hero.z); L.updateMatrixWorld(); see(L, this.shL); U.uShLM.value.multiplyMatrices(L.projectionMatrix, L.matrixWorldInverse); U.uShLD.value.copy(this.lightDir);
    const sx = Math.sin(hero.yaw), cz = Math.cos(hero.yaw), H = this.shCamH; H.position.set(hero.x + sx * 2.1, .66, hero.z + cz * 2.1); H.lookAt(hero.x + sx * 12, .3, hero.z + cz * 12); H.updateMatrixWorld(); see(H, this.shH); U.uShHM.value.multiplyMatrices(H.projectionMatrix, H.matrixWorldInverse);
    // 2. live cube map around the car, a face or two per frame
    U.uEnv.value = this.none.cube; U.uPass.value = 2; const cc = this.cubeCam; cc.position.set(hero.x, 1.15, hero.z); U.uCamP.value.copy(cc.position); cc.updateMatrixWorld(); detail(hero.x, hero.z, -99, 80);
    if (!this.cubeReady) { cc.update(gl, scene); this.cubeReady = true; } else for (let i = 0; i < q.faces - (q.lazy && this.frame % 2 ? 1 : 0); i++) { const f = this.face = ((this.face ?? -1) + 1) % 6; see(cc.children[f], cc.renderTarget, f); }
    U.uEnv.value = cc.renderTarget.texture;
    // 3. the street upside down, for the wet road
    U.uPass.value = 1; U.uMir.value = -1; scene.scale.y = -1; place(); U.uCamP.value.copy(cam.position); U.uCamP.value.y *= -1; cam.layers.set(LAYER.mirror); detail(cam.position.x, cam.position.z, 20, 170); see(cam, rt.mirror); scene.scale.y = 1; place(); U.uMir.value = 1;
    // 4. the real view
    U.uPass.value = 0; U.uShade.value = 1; U.uShL.value = this.shL.depthTexture; U.uShH.value = this.shH.depthTexture; U.uMirror.value = rt.mirror.texture; U.uCamP.value.copy(cam.position); cam.layers.set(LAYER.main); detail(cam.position.x, cam.position.z, 75, 1e9); see(cam, rt.main);
    // 5. fog, 6. fog composite and motion blur
    const VP = (this.vp ??= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), inv = this.mVol.uniforms.uInvVP.value.copy(VP).invert();
    this.mVol.uniforms.uDepth.value = rt.main.depthTexture; this.mVol.uniforms.uSteps.value = q.steps; this.mVol.uniforms.uFrame.value = this.frame % 64; this.blit(this.mVol, rt.vol);
    const m = this.mMerge.uniforms; m.uTex.value = rt.main.texture; m.uFog.value = rt.vol.texture; m.uDepth.value = rt.main.depthTexture; m.uReproj.value.multiplyMatrices(this.fresh ? VP : this.prevVP, inv); m.uFogPx.value.set(1 / rt.vol.width, 1 / rt.vol.height); m.uBlur.value = q.blur * fx.blur * Math.min(2, .0125 / Math.max(dt, .004)); m.uNear.value = cam.near; m.uFar.value = cam.far; this.blit(this.mMerge, rt.merge); this.prevVP.copy(VP); this.fresh = false;
    // 7. bloom
    let src = rt.merge; rt.bloom.forEach((t, i) => { const d = this.mDown.uniforms; d.uTex.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.blit(this.mDown, t); src = t; });
    for (let i = rt.bloom.length - 1; i > 0; i--) { const d = this.mUp.uniforms; d.uTex.value = rt.bloom[i].texture; d.uPx.value.set(1 / rt.bloom[i].width, 1 / rt.bloom[i].height); d.uGain.value = .95; this.blit(this.mUp, rt.bloom[i - 1]); }
    // 8. lens, tone map, antialias
    const n = this.mFinal.uniforms; n.uTex.value = rt.merge.texture; n.uBloom.value = rt.bloom[0].texture; n.uSpeed.value = fx.speed01; n.uWet.value = fx.wet; n.uFade.value = fx.fade; n.uExposure.value = this.exposure; this.blit(this.mFinal, rt.ldr);
    this.mAA.uniforms.uTex.value = rt.ldr.texture; this.mAA.uniforms.uPx.value.set(1 / this.w, 1 / this.h); this.blit(this.mAA, null);
  }
}
