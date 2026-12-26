// All GLSL. Every surface shares COMMON: baked light volume, headlights, shadows, wetness and fog, so the whole scene agrees on its lighting.
import { BOUNDS, VOL } from './world.js';
const f = n => Number(n).toFixed(4);
export const NCARS = 6, BEAMS = 10;

export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2DArray; precision highp sampler2DShadow;
#define saturate(x) clamp(x, 0., 1.)
uniform sampler3D uVolC, uVolD; uniform sampler2DArray uSkin; uniform samplerCube uEnv; uniform sampler2DShadow uShL, uShH, uSunMap;
uniform mat4 uShLM, uShHM, uSunM; uniform vec3 uCamP, uFogC, uAmb; uniform float uTime, uPass, uShade, uFogD, uShHead;      // uPass 0 main, 1 mirror, 2 cube
uniform vec4 uCarA[${NCARS}], uCarB[${NCARS}];                                          // A: x z and the way it points, B: brake, half length, headlight, active
uniform vec3 uShLD, uSunC, uSunD, uHorizon; uniform float uShSun, uLamp;      // uShSun: 1 when the moving shadow belongs to the sun rather than a street lamp
const vec3 V0 = vec3(${f(BOUNDS.x0)}, 0., ${f(BOUNDS.z0)}), VS = vec3(${f(VOL.nx * VOL.cell)}, ${f(VOL.ny * VOL.step)}, ${f(VOL.nz * VOL.cell)});
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h23(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
uniform sampler2D uNoise;      // baked, 16 cells a side: r four layers of noise, g one layer
float vn(vec2 p) { return textureLod(uNoise, p / 16., 0.).g; }
float fbm(vec2 p) { return textureLod(uNoise, p / 16., 0.).r; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

struct Lit { vec3 c, d; float k; };
vec3 lampsAt(vec3 p) { vec3 u = (p - V0) / VS; return textureLod(uVolC, u, 0.).rgb * uLamp * saturate(2.2 - u.y * 1.2) * step(0., u.x) * step(u.x, 1.) * step(0., u.z) * step(u.z, 1.); }
Lit probe(vec3 p) {
  Lit l; l.c = lampsAt(p); vec3 d = textureLod(uVolD, (p - V0) / VS, 0.).xyz; float m = length(d); l.d = m > .001 ? d / m : vec3(0, 1, 0); l.k = saturate(m); return l;
}
vec3 ambient(vec3 n) { return mix(vec3(.026, .020, .030), vec3(.018, .028, .050), n.y * .5 + .5) * uAmb; }
vec3 diffuseOf(Lit l, vec3 n) { return l.c * ((1. - l.k) * .42 + l.k * max(dot(n, l.d), 0.) + .06) + ambient(n); }
/** Is this point in the sun? One look at a shadow map of the whole city, sharp to a quarter of a metre. */
float sunny(vec3 p) { vec3 c = (uSunM * vec4(p, 1.)).xyz; vec2 e = abs(c.xy - .5); return max(e.x, e.y) > .5 ? 1. : textureLod(uSunMap, c, 0.); }
vec3 sunOn(vec3 p, vec3 N, vec3 n) { return uSunC * max(dot(n, uSunD), 0.) * step(0., dot(N, uSunD) + .02) * sunny(p + N * .12); }
float ggx(float nh, float r) { float a = r * r, d = nh * nh * (a * a - 1.) + 1.; return a * a / (3.1416 * d * d); }
vec3 specOf(Lit l, vec3 n, vec3 v, float r) { r = clamp(r + (1. - l.k) * .35, .08, 1.); vec3 h = normalize(l.d + v); return l.c * l.k * ggx(saturate(dot(n, h)), r) * saturate(dot(n, l.d)) * .25 / max(.15, dot(n, v)); }

float lampShadow(vec3 p) { if (uShade < .5 || uPass > .5) return 1.; vec4 c = uShLM * vec4(p, 1.); vec2 e = abs(c.xy); float m = max(e.x, e.y); return m > 1. ? 1. : mix(1., textureLod(uShL, c.xyz * .5 + vec3(.5, .5, .4975), 0.), smoothstep(1., .8, m)); }
// headlights, brake glow and underglow of every nearby car
vec3 carLights(vec3 p, vec3 n) {
  vec3 o = vec3(0);
  for (int i = 0; i < ${NCARS}; i++) {
    vec4 a = uCarA[i], b = uCarB[i]; if (b.w < .5) continue; vec2 fw = a.zw, q = p.xz - a.xy; float al = dot(q, fw), la = dot(q, vec2(-fw.y, fw.x)); if (al < -16. || al > 90. || abs(la) > 30.) continue;
    if (al > 1.6 && b.z > .02) { vec3 L = vec3(a.x, .62, a.y); L.xz += fw * 2.1; vec3 v = p - L; float d2 = dot(v, v), d = sqrt(d2); v /= d; float ca = dot(v.xz, fw), sd = dot(v.xz, vec2(-fw.y, fw.x)), up = v.y;
      float cone = smoothstep(.80, .985, ca) * smoothstep(.055, -.02, up - max(0., sd) * .06) * (.35 + .65 * smoothstep(-.4, -.02, up)); float sh = 1.;
      if (i == 0 && uShHead > .5 && uPass < .5) { vec4 c = uShHM * vec4(p + n * .03, 1.); vec3 k = c.xyz / c.w; if (c.w > 0. && max(abs(k.x), abs(k.y)) < 1.) sh = textureLod(uShH, k * .5 + vec3(.5, .5, .4994), 0.); }
      o += vec3(1., .95, .86) * b.z * cone * sh * 420. / (d2 + 12.) * exp(-d * .012) * (max(dot(n, -v), 0.) * .92 + .08); }
    vec3 T = vec3(a.x, .75, a.y); T.xz -= fw * (b.y + .15); vec3 v = T - p; float d2 = dot(v, v); if (al < -1.2) o += vec3(1., .035, .02) * (.5 + b.x * 3.6) * (max(dot(n, normalize(v)), 0.) * .8 + .2) / (d2 + .7) * smoothstep(-1.2, -2.2, al);
  } return o;
}
float carOcclusion(vec3 p) { float o = 1.; for (int i = 0; i < ${NCARS}; i++) { vec4 a = uCarA[i]; if (uCarB[i].w < .5) continue; vec2 fw = a.zw, q = p.xz - a.xy; if (dot(q, q) > 16.) continue; vec2 e = abs(vec2(dot(q, vec2(-fw.y, fw.x)), dot(q, fw))) - vec2(.72, uCarB[i].y - .45); float d = length(max(e, 0.)) + min(max(e.x, e.y), 0.); o *= 1. - .93 * smoothstep(.62, -.25, d); } return o; }
// the main picture is stored squeezed into 0..1, so edges between neon and night smooth out as the eye sees them; the last pass undoes it
vec3 pack(vec3 c) { return uPass < .5 ? c / (1. + max(c.r, max(c.g, c.b))) : c; }
vec3 fogged(vec3 c, vec3 p) { if (uPass < .5) return pack(c); float d = distance(p, uCamP), t = exp(-d * .0042 * uFogD * exp(-max(p.y, 0.) * .008)); return mix(uFogC * 1.6 + vec3(.03, .016, .008) * exp(-max(p.y, 0.) * .03), c, t); }
// pixel art, sharp at any size: each texel keeps a crisp edge exactly one screen pixel wide
vec4 surf(vec2 m, float layer, out vec3 nr) { vec2 uv = m * 8., w = clamp(fwidth(uv), 1e-4, 1.), t = uv - .5, i = floor(t), q = clamp((t - i - .5) / w + .5, 0., 1.); vec4 k = texture(uSkin, vec3((i + .5 + q) / 32., layer)); nr = k.gba; return vec4(vec3(k.r * k.r), k.a); }
// a wall made of blocks: soft bevels between them and a shade of its own for each, gone once they are smaller than a pixel
vec3 cubes(vec2 q, float bevel, vec3 N, vec3 T, float vary, inout vec3 alb) { vec2 w = fwidth(q); float f = saturate(1.5 - 3. * max(w.x, w.y)); if (f <= 0.) return N; vec2 e = fract(q) - .5, b = smoothstep(.5 - bevel, .5, abs(e)) * f; alb *= 1. + (h21(floor(q)) - .5) * vary * f; alb *= 1. - .3 * max(b.x * b.x, b.y * b.y); b *= sign(e) * .55; return normalize(N + T * b.x + cross(N, T) * b.y); }
vec3 bend(vec3 N, vec3 T, vec3 nr, float s, vec3 vW) { vec3 B = cross(N, T); s *= saturate(1.6 - distance(vW, uCamP) / 45.); vec2 k = (nr.xy * 2. - 1.) * s; return normalize(N + T * k.x + B * k.y); }
`;

const VHEAD = /* glsl */`uniform float uMir; varying vec3 vW, vN;
vec4 place(vec4 wp) { vW = vec3(wp.x, wp.y * uMir, wp.z); return projectionMatrix * viewMatrix * wp; }`;

// ---------- buildings and every box-shaped prop ----------
export const BOX_VS = /* glsl */`${VHEAD}
precision highp sampler2D; uniform sampler2D uBoxes; varying vec2 vU; varying vec3 vT; flat varying vec4 vI, vF;
void main() {
  int b = gl_VertexID / 24, f = gl_VertexID % 24 / 4, k = gl_VertexID % 4; ivec2 o = ivec2(b % 512 * 3, b / 512); vec4 aPos = texelFetch(uBoxes, o, 0), aDim = texelFetch(uBoxes, o + ivec2(1, 0), 0), aTint = texelFetch(uBoxes, o + ivec2(2, 0), 0);
  float side = float(f % 2) * 2. - 1.; vec3 position = vec3(side, float(k % 2) * 2. - 1., float(k / 2) * 2. - 1.) * .5, normal = vec3(side, 0, 0); if (f / 2 == 1) { position = position.zxy; normal = normal.zxy; } else if (f / 2 == 2) { position = position.yzx; normal = normal.yzx; }
  vec3 l = position * vec3(aDim.x * 2., aDim.y, aDim.z * 2.); l.y += aDim.y * .5; float c = cos(aPos.w), s = sin(aPos.w); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c);
  vec3 n = normal, t = abs(n.x) > .5 ? vec3(0, 0, -n.x) : vec3(n.z + abs(n.y), 0, 0); float w = abs(n.x) > .5 ? aDim.z : aDim.x;
  vN = R * n; vT = R * t; vU = vec2(dot(l, t) + w, abs(n.y) > .5 ? l.z : l.y); vI = vec4(w * 2., aDim.y, aDim.w, aTint.w); vF = vec4(aTint.rgb, aPos.y);
  gl_Position = place(modelMatrix * vec4(R * l + aPos.xyz, 1.));
}`;
export const BOX_FS = /* glsl */`${COMMON}
varying vec3 vW, vN, vT; varying vec2 vU; flat varying vec4 vI, vF;
vec3 paintOf(float k) { k = floor(k * 10.); return k < 1. ? vec3(.80, .36, .24) : k < 2. ? vec3(.20, .52, .56) : k < 3. ? vec3(.86, .74, .54) : k < 4. ? vec3(.88, .60, .20) : k < 5. ? vec3(.84, .46, .52) : k < 6. ? vec3(.34, .42, .62) : k < 7. ? vec3(.50, .70, .56) : k < 8. ? vec3(.60, .20, .20) : k < 9. ? vec3(.56, .46, .70) : vec3(.36, .37, .42); }
// a stocked shop behind the glass, drawn in 1/8 m pixels: find where the view ray meets the room, then look up what stands there
vec3 shopIn(vec2 p, vec2 size, vec3 d, vec3 id, vec3 tint) {
  const float depth = 4.; vec3 q = vec3(p, 0.), far = vec3(d.x > 0. ? size.x : 0., d.y > 0. ? size.y : 0., depth), t = (far - q) / d; float m = min(t.x, min(t.y, t.z)); vec3 h = q + d * m; h = (floor(h * 8.) + .5) / 8.;
  float lamp = .35 + .65 * h.y / size.y; vec3 wall = mix(vec3(.75, .62, .48), id, .35); if (m == t.y) return d.y > 0. ? tint * (1. + 2.4 * step(.5, fract(h.x * .5)) * step(.5, fract(h.z * .5))) : wall * tint * (.32 + .1 * step(.5, fract((floor(h.x) + floor(h.z)) * .5)));
  float x = m == t.z ? h.x : h.z; vec2 g = vec2(x / .5, h.y / .75), c = floor(g), e = fract(g); vec3 k = h23(c + id.xy * 57.); float item = step(.25, e.x) * step(.17, e.y) * step(e.y, .45 + .4 * k.z) * step(h.y, 2.6); return mix(wall * .35, (k * k * 1.3 + .1) * (1. + .6 * step(.7, k.y)), item) * tint * lamp * (m == t.z ? 1. : .7);
}
void main() {
  vec3 N = normalize(vN), T = normalize(vT), V = normalize(vW - uCamP); float st = floor(vI.z), shop = step(.25, fract(vI.z)), sd = vI.w;
  if (st > 19.) { gl_FragColor = vec4(fogged(vF.rgb, vW), 1.); return; }
  float dist = distance(vW, uCamP), layer = st < 1. ? 3. : st < 2. ? 4. : st < 3. ? 6. : st < 4. ? 2. : st < 5. ? 7. : st < 11. ? 3. : st < 12. ? 4. : 5., glass = 0., deep = 1., v = vU.y; vec3 tone = st > 9. ? vF.rgb : paintOf(fract(sd * 7.31)), inside = vec3(0), up = vec3(0, 1, 0), n = N; if (st > .5 && st < 1.5) tone = vec3(.13, .16, .22);
  if (st > 12.5 && st < 13.5) { tone = mix(vF.rgb, vec3(.95, .93, .88), step(.5, fract((abs(N.y) > .5 ? vU.x : abs(N.x * vT.z) > 2. ? 0. : vU.x) * .5))); layer = 3.; }
  float blur = 0.; vec2 pane = vec2(0); bool wall = st < 9. && abs(N.y) < .5;
  if (wall) {
    float base = shop > .5 ? 5. : 0.; bool ground = shop > .5 && v < base && abs(vF.w) < .1; vec2 size = st < 1. ? vec2(3., 3.5) : st < 2. ? vec2(1.5, 3.5) : st < 3. ? vec2(2.5, 3.5) : st < 4. ? vec2(4., 4.) : vec2(2., 3.5); vec4 r = st < 1. ? vec4(.5, 2.5, 1., 3.) : st < 2. ? vec4(.125, 1.5, .5, 3.5) : st < 3. ? vec4(.5, 2., 1., 3.) : st < 4. ? vec4(.5, 3.5, 1.5, 3.) : vec4(.5, 2., 1., 3.); if (ground) { size = vec2(5.); r = vec4(.5, 4.5, .5, 3.5); }
    float count = max(1., floor(vI.x / size.x)); vec2 g = vec2(vU.x - (vI.x - count * size.x) * .5, v - (ground ? 0. : base)), id = floor(g / size), p = g - id * size, w = fwidth(vU); vec3 k = h23(id + sd * 173.); blur = smoothstep(.35, 1.1, max(w.x, w.y));
    vec2 a = smoothstep(r.xz - w * .5, r.xz + w * .5, p) * smoothstep(r.yw + w * .5, r.yw - w * .5, p); float ok = step(0., id.x) * step(id.x, count - 1.) * step(v, vI.y - .6), frac = (r.y - r.x) * (r.w - r.z) / (size.x * size.y); float in4 = mix(a.x * a.y, frac, blur) * ok;
    float lit = ground ? step(.14, k.x) : step(k.x, st < 1. ? .42 : st < 2. ? .12 + .55 * step(.6, h21(vec2(id.y, sd * 91.))) : .34); vec3 lamp = ground ? mix(vF.rgb, vec3(1., .8, .58), .4) * 1.9 : (k.y < .55 ? vec3(1., .62, .28) : k.y < .75 ? vec3(.55, .85, 1.) : k.y < .9 ? vec3(1., .45, .62) : vec3(.6, 1., .8)) * (.6 + 1. * k.z);
    glass = in4;
    if (in4 > 0. && blur < .98) { // windows sit half a block back, so their sides show as you pass
      vec3 d = vec3(dot(V, T), V.y, max(.04, -dot(V, N))); float D = st > .5 && st < 1.5 && !ground ? .12 : .45; vec2 edge = mix(r.xz, r.yw, step(0., d.xy)), tt = (edge - p) / (abs(d.xy) + 1e-4) * sign(d.xy); float t = min(tt.x, tt.y);
      if (uPass < .5 && t < D / d.z) { glass *= blur; deep = mix(1. - .5 * saturate(t * d.z / D) - .15, 1., blur); n = tt.x < tt.y ? -T * sign(d.x) : -up * sign(d.y); }
      else { vec2 h = uPass < .5 ? p + d.xy / d.z * D : p, o = r.yw - r.xz, q = h - r.xz, c = floor(q * 8.); float bar = ground ? step(abs(q.x - o.x * .5), .07) : max(step(abs(q.x - o.x * .5), .065), step(abs(q.y - o.y * .62), .065)) * step(1.5, st + step(st, .5) * 2.); bar = max(bar, max(step(min(q.x, o.x - q.x), .09), step(min(q.y, o.y - q.y), .09))); pane = id;
        if (lit > .5) { if (ground) inside = uPass < .5 ? shopIn(q, o, d, h23(id * 1.7 + sd * 31.), lamp) : lamp * .5; else { float curtain = step(.45, k.y) * step(abs(q.x - o.x * .5), o.x * .5) * step(o.x * .3, abs(q.x - o.x * .5)), shelf = step(q.y, .3 + .5 * h11(floor(q.x * 4.) + id.x * 7. + sd * 9.)) * step(.35, k.z); inside = lamp * (.55 + .45 * q.y / o.y) * (1. - .55 * curtain * (.7 + .3 * mod(c.x, 2.))) * (1. - .75 * shelf); } }
        inside = mix(inside * (1. - bar * .92), lamp * lit * (ground ? .45 : .5), blur); glass *= 1. - bar * (1. - blur) * .55; if (ground && lit < .5) { glass = 0.; layer = 5.; tone = vec3(.55, .58, .64); } } }
  }
  vec3 nr, alb = tone; float ro = .8; vec4 a = surf(vU, layer, nr); alb *= a.rgb * 1.1; ro = a.a; if (n == N) { vec3 c = cubes(vU * 2., .1, N, T, .22, alb); n = bend(c, T, nr, .8, vW); } alb *= deep;
  if (abs(N.y) < .5) alb *= .55 + .45 * smoothstep(0., 1.6, vW.y); else alb *= .62;
  Lit l = probe(vW + N * 2.1); l.c *= mix(lampShadow(vW + N * .05), 1., uShSun); vec3 col = alb * (diffuseOf(l, n) + carLights(vW, n) + sunOn(vW, N, n));
  if (glass > 0.) { vec3 tilt = normalize(N + (h23(pane + sd * 57.) - .5) * .10), R = reflect(V, tilt); float fr = mix(.42, .06, uLamp) + .55 * pow(1. - saturate(dot(-V, tilt)), 4.); vec3 env = uPass < .5 ? textureLod(uEnv, R, 1.8).rgb : vec3(.02); col = mix(col, inside * mix(.12, 1., uLamp) + env * fr + alb * 0. + vec3(.004, .006, .010) + uSunC * sunny(vW + N * 1.5) * pow(saturate(dot(R, uSunD)), 220.) * .8, glass); }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- signs, LED walls, chevrons ----------
export const SIGN_VS = /* glsl */`${VHEAD}
attribute vec4 aPos, aDim, aUV, aTint; varying vec2 vU; flat varying vec4 vI, vF, vR; varying vec3 vT;
void main() { vec3 l = position * aDim.xyz; float c = cos(aPos.w), s = sin(aPos.w); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c); vN = R * normal; vT = R * vec3(normal.z, 0, 0); vU = vec2(position.x * normal.z + .5, position.y + .5); vR = aUV; vI = vec4(aDim.xy, aDim.w, abs(normal.z)); vF = aTint; gl_Position = place(modelMatrix * vec4(R * l + aPos.xyz, 1.)); }`;
export const SIGN_FS = /* glsl */`${COMMON}
uniform sampler2D uAtlas; varying vec3 vW, vN, vT; varying vec2 vU; flat varying vec4 vI, vF, vR;
void main() {
  vec3 col; float fade = saturate(1.4 - distance(vW, uCamP) / 60.);
  vec2 cell = vU * vI.xy * 16., cw = fwidth(cell); float px16 = saturate(1.6 - 2. * max(cw.x, cw.y)); vec2 pu = mix(vU, (floor(cell) + .5) / (vI.xy * 16.), step(.01, px16)); float gap = 1. - .55 * px16 * smoothstep(.34, .5, max(abs(fract(cell.x) - .5), abs(fract(cell.y) - .5)));
  if (vI.w < .5) { Lit l = probe(vW + vN * 2.); col = vec3(.06) * diffuseOf(l, vN) + (vI.z < .5 ? vF.rgb * .10 : vec3(.01)); }
  else if (vI.z < .5) { vec2 au = mix(vR.xy, vR.zw, pu); vec3 rgb = textureGrad(uAtlas, au, dFdx(vU) * (vR.zw - vR.xy), dFdy(vU) * (vR.zw - vR.xy)).rgb; float t = rgb.r; float board = step(.001, abs(rgb.r - rgb.g) + abs(rgb.g - rgb.b)); float fl = vF.w > .93 ? .55 + .45 * smoothstep(.35, .5, vn(vec2(uTime * 1.6, vF.w * 99.))) : 1.;
      col = vF.r == vF.g && vF.g == vF.b ? rgb * rgb * vF.rgb * 2.4 : (vF.rgb * t * t * 3.4 + vF.rgb * vF.rgb * t * .5 + vec3(.55) * pow(t, 6.)) * fl; col *= gap; }
  else if (vI.z < 1.5) { float k = uTime / 9. + vF.w * 13., a = mod(floor(k), 4.), m = fract(k); vec2 u = (floor(vU * vI.xy * 11.) + .5) / (vI.xy * 11.); float wipe = step(1. - smoothstep(.95, 1., m), fract(u.y * 9.)); a = mod(a + wipe, 4.); u.x = clamp(u.x + .012 * sin(u.y * 9. + uTime * .7), 0., 1.);
      vec3 c = textureLod(uAtlas, vec2((a + u.x * .996 + .002) * .25, u.y * .249 + .0005), 0.).rgb; vec2 px = vU * vI.xy * 11.; vec2 g = abs(fract(px) - .5); float dots = mix(1., smoothstep(.5, .22, length(g)) * 1.9, fade); col = c * c * mix(2.6, 1.3, smoothstep(.5, 1., min(c.r, min(c.g, c.b)))) * dots * (.9 + .1 * sin(vU.y * 30. - uTime * 3.)); }
  else { float dir = vF.w > .5 ? 1. : -1., x = vU.x * vI.x * dir, y = abs(vU.y - .5) * vI.y; float s = fract((x + y * 1.1) / .86 - uTime * .55 * 1.); float on = smoothstep(.0, .04, s) * smoothstep(.46, .42, s); col = mix(vec3(.012), vF.rgb * 3.6, on); }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- barriers, pavements, viaduct, poles, cables ----------
export const MESH_VS = /* glsl */`${VHEAD}
attribute vec2 aMat; attribute vec3 aCol; varying vec2 vU, vM; varying vec3 vC; void main() { vN = normal; vU = uv; vM = aMat; vC = aCol; gl_Position = place(modelMatrix * vec4(position, 1.)); }`;
export const MESH_FS = /* glsl */`${COMMON}
uniform sampler2D uMirror; uniform vec4 uLand; uniform vec2 uRes; uniform float uRain, uDamp; varying vec3 vW, vN, vC; varying vec2 vU, vM;
void main() {
  vec3 N = normalize(vN), V = normalize(vW - uCamP); if (vM.y > 0.) { float seg = smoothstep(.0, .03, abs(fract(vU.x / 4.) - .5) - .02); gl_FragColor = vec4(fogged(vC * vM.y * (.25 + .75 * seg), vW), 1.); return; }
  bool flatUp = abs(N.y) > .9; vec3 T = normalize(flatUp ? vec3(1, 0, 0) : cross(vec3(0, 1, 0), N)); vec2 uv = flatUp ? vW.xz : vec2(vU.x, vW.y); vec3 nr; vec4 a = surf(uv, floor(vM.x + .5), nr); vec3 alb = vC * a.rgb;
  if (!flatUp && vW.y < .8 && vM.x > 2.5 && vM.x < 3.5) { float run = step(.5, fract(vU.x / 48.)), k = step(.5, fract(vU.x / 2.)); alb = mix(alb, mix(vec3(.90, .92, .95), run > .5 ? vec3(.92, .10, .14) : vec3(.10, .45, .95), k) * a.rgb, .9); }       // painted blocks along the barrier
  bool paved = flatUp && vW.y < .5 && uLand.w < .5; float low = paved ? fbm(vW.xz * .16 + 4.) * .75 + fbm(vW.xz * .6) * .25 : 0., pud = smoothstep(.52, .60, low) * uRain, damp = paved ? (.6 + .4 * smoothstep(.3, .55, low)) * uDamp : 0.; alb *= 1. - .45 * min(damp, 1.);       // the same puddles as on the road
  vec3 n = bend(cubes(flatUp ? uv : uv * vec2(1., 1.25), flatUp ? .03 : .06, N, T, flatUp ? .10 : .12, alb), T, nr, .7, vW); float up = saturate(N.y);
  Lit l = probe(vW + N * 1.2); float sh = lampShadow(vW + N * .04), occ = up > .5 ? carOcclusion(vW) : 1.; l.c *= mix(sh, 1., uShSun); vec3 col = alb * (diffuseOf(l, n) + carLights(vW, n) + sunOn(vW, flatUp ? N : vec3(0, 1, 0), n) * mix(1., sh, uShSun)) * occ; float ro = mix(a.a, .3, .6); col += specOf(l, n, -V, ro) * .12;
  if (uPass < .5 && paved) { n = normalize(mix(n, N, max(pud, .6))); float F = .02 + .98 * pow(1. - saturate(dot(-V, n)), 5.), r = mix(.22, .015, pud); col = mix(col, textureLod(uMirror, gl_FragCoord.xy / uRes + n.xz * vec2(.055, .10) * (.35 + r), r * 7.5).rgb, saturate(F * mix(.5 + .4 * damp, 1., pud) + damp * .06) * occ); }
  else if (uPass < .5) { float F = .02 + .7 * pow(1. - saturate(dot(-V, n)), 5.); col += textureLod(uEnv, reflect(V, n), 1.5 + ro * 5.).rgb * F * .5; }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- the wet road ----------
export const ROAD_VS = /* glsl */`${VHEAD} attribute vec2 aLane; varying vec2 vL; void main() { vN = vec3(0, 1, 0); vL = aLane; gl_Position = place(modelMatrix * vec4(position, 1.)); }`;
export const ROAD_FS = /* glsl */`${COMMON}
uniform sampler2D uMirror, uMap; uniform vec4 uLand; uniform float uSea; uniform vec2 uRes; uniform int uTaps; uniform float uLap, uRain, uDamp, uDrops; varying vec3 vW, vN; varying vec2 vL;
vec2 ripples(vec2 p, float t) { vec2 o = vec2(0); for (int k = 0; k < 2; k++) { p = p * 1.37 + 11.3; vec2 i = floor(p), q = fract(p) - .5; vec3 h = h23(i + float(k) * 31.); float a = fract(t * (.9 + h.z * .5) + h.x), d = length(q - (h.xy - .5) * .5); o += (q / (d + .01)) * sin((d - a * .42) * 58.) * smoothstep(.09, 0., abs(d - a * .42)) * (1. - a); } return o; }
void main() {
  vec3 V = normalize(vW - uCamP); float dist = distance(vW, uCamP), lat = vL.x, s = vL.y; vec2 p = vW.xz;
  vec3 nr; vec4 a = surf(p, 0., nr); float fw = fwidth(lat) + .004, fine = step(max(fwidth(p.x), fwidth(p.y)) * 4., .8); vec2 pq = mix(p, (floor(p * 4.) + .5) / 4., fine), pe = mix(p, (floor(p * 8.) + .5) / 8., fine);       // everything on the road is drawn in 1/8 or 1/4 m squares
  vec3 alb = a.rgb * vec3(.155, .16, .185) * (.92 + .16 * h21(floor(p * 2.))); float ro = a.a; bool on = abs(lat) < 9.5; float wear = step(.34, fbm(pe * .9) * .75 + h21(pe) * .35);
  if (on) { float ed = smoothstep(.125 + fw, .125, abs(abs(lat) - 8.6)), dash = smoothstep(.125 + fw, .125, abs(abs(lat) - 3.)) * step(fract(s / 9.), .42) * (1. - uLand.w); float m = max(ed, dash) * wear;
    if (s < 6.) { vec2 c = floor(vec2(lat, s) / .75); m = max(m, step(abs(s - 1.5), 1.5) * mod(c.x + c.y, 2.)); }
    float back = uLap - s; if (back < 62. && back > 4.) { float r = fract((back - 8.) / 9.), side = step(.5, fract((back - 8.) / 18.)) * 2. - 1.; m = max(m, step(abs(abs(lat - side * 3.) - 1.5), .125) * step(r, .5) + step(abs(lat - side * 3.), 1.5) * step(r, .028)); }
    alb = mix(alb, vec3(.86, .84, .78), m * .85); ro = mix(ro, .5, m * .5); alb *= 1. - .25 * step(abs(abs(abs(lat) - 5.8) - .85), .3); }
  else if (p.x > uSea - 27. && p.x < uSea) alb = vec3(.62, .47, .29) * (.86 + .2 * h21(floor(p * 2.)) + .1 * h21(floor(p * .5)));      // sand
  else if (uLand.w > .5) alb = uLand.rgb * (.74 + .20 * h21(floor(p * 2.)) + .16 * h21(floor(p * .5)) + .12 * step(.5, fract(p.x / 24.)) + .25 * (a.r - .7));      // open land, mown in stripes
  else alb *= 1.6;
  bool sea = !on && p.x >= uSea, dry = !on && !sea && (uLand.w > .5 || p.x > uSea - 27.);
  // standing water collects in low spots, ruts and against the kerb
  float low = fbm(pq * .16 + 4.) * .75 + fbm(pq * .6) * .25 + (on ? .16 * smoothstep(6.8, 9.3, abs(lat)) + .05 * smoothstep(.6, 0., abs(abs(abs(lat) - 5.8) - .85)) : .0); float pud = mix(smoothstep(.52, .60, low), step(.555, low), fine) * uRain, damp = (.72 + .28 * smoothstep(.3, .55, low)) * uDamp; if (dry) { pud = 0.; damp *= .25; }
  if (sea) { pud = 1.; damp = 0.; vec2 q = (floor(p * 2.) + .5) / 2.; float w = p.x - uSea, tide = 2.5 * sin(uTime * .5 + q.y * .06) + 2. * fbm(q * .3 + uTime * .05); alb = mix(vec3(.05, .30, .32), vec3(.008, .07, .13), smoothstep(0., 90., w)); alb = mix(alb, vec3(.8, .88, .9), step(w, 3. + tide) * step(.25, h21(q)) + step(.86, fbm(q * vec2(.12, .03) + vec2(uTime * .06, 0.)) + .1 * h21(q)) * .5); }
  alb *= mix(1., .42, damp); vec3 N = vec3(0, 1, 0), n = normalize(vec3((nr.x * 2. - 1.) * .55, 1., (nr.y * 2. - 1.) * .55)); n = normalize(mix(n, N, max(pud, saturate(dist / 55.) * .8)));
  if (dist < 45. && uPass < .5 && pud * uDrops > .02) { vec2 r = ripples(pe * 2.2, uTime * 1.5) * pud * uDrops * (1. - dist / 45.); n = normalize(n + vec3(r.x, 0, r.y) * .26); }
  if (sea) { float t = uTime * .22, w = 1. / (1. + dist * .012); vec2 q = pq * .22; n = normalize(vec3((fbm(q + vec2(t, 0.)) - .5) * .30 * w, 1., (fbm(q * 1.3 + vec2(7., t)) - .5) * .30 * w)); }
  float rough = mix(mix(ro * .55, .20, damp), .015, pud), occ = carOcclusion(vW), sh = lampShadow(vW);
  vec3 E = texture(uMap, (p - V0.xz) / vec2(${f(BOUNDS.x1 - BOUNDS.x0)}, ${f(BOUNDS.z1 - BOUNDS.z0)})).rgb * uLamp; Lit l = probe(vec3(p.x, 1.4, p.y));
  float sun = sunny(vW); vec3 col = alb * (E * mix(1., sh, .85 * (1. - uShSun)) * (.55 + .45 * max(dot(n, l.d), 0.) / max(.3, l.d.y)) + ambient(n) + carLights(vW, n) + uSunC * max(dot(n, uSunD), 0.) * sun * mix(1., sh, uShSun)) * occ;
  float F = 1. - saturate(dot(-V, n)); F = .02 + .98 * F * F * F * F * F; F = dry ? 0. : mix(F * (.5 + .4 * damp), F, pud);
  vec3 refl;
  if (uPass > .5) refl = l.c * .10 + uFogC;
  else { vec2 uv = gl_FragCoord.xy / uRes + n.xz * vec2(.055, .10) * (.35 + rough); float spread = rough * .20 * saturate(6. / dist + .22), j = ign(gl_FragCoord.xy); refl = vec3(0); float wsum = 0.; int taps = rough < .035 ? 1 : F < .12 ? 5 : uTaps;      // still water needs one look, asphalt a spread of them
    for (int i = 0; i < taps; i++) { float k = taps == 1 ? 0. : (float(i) + j) / float(taps) - .42, w = exp(-k * k * 5.); refl += textureLod(uMirror, uv - vec2((h11(float(i) + j) - .5) * spread * .16, k * spread), rough * 7.5).rgb * w; wsum += w; } refl /= wsum; }
  col = mix(col, refl, F * mix(.55, 1., occ)) + refl * (1. - pud) * damp * .085 * occ; col += specOf(l, n, -V, rough + .12) * .10 * occ * sh + uSunC * sun * mix(1., sh, uShSun) * ggx(saturate(dot(n, normalize(uSunD - V))), max(rough, .12)) * F * .5;
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- block models: cars, trees, people, props, clouds, air traffic ----------
export const VOX_VS = /* glsl */`${VHEAD} uniform float uTime; attribute vec4 aN, aC; attribute vec2 aU; varying vec2 vU; varying float vAO; flat varying vec4 vC;
#ifdef FLY
attribute vec4 aI, aJ;      // start x y z heading; speed, range, size
#endif
void main() { vec3 p = position, n = aN.xyz; float k = floor(aC.a * 255. + .5); if (k > 19.5 && k < 27.5) p.y += max(0., sin(uTime * 7. + k * 2.4)) * .14;
#ifdef FLY
  float c = cos(aI.w), s = sin(aI.w); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c); float run = mod(uTime * aJ.x + aJ.w * aJ.y, aJ.y) - aJ.y * .5; p = R * (p * aJ.z + vec3(0, sin(uTime + aJ.w * 40.) * .4 * step(1., aJ.x) * step(aJ.z, 2.), run)) + aI.xyz; n = R * n;
#endif
  vC = vec4(aC.rgb, k); vU = aU; vAO = aN.w; vN = normalize(mat3(modelMatrix) * n); vN.y *= uMir; gl_Position = place(modelMatrix * vec4(p, 1.)); }`;
export const VOX_FS = /* glsl */`${COMMON}
varying vec3 vW, vN; varying vec2 vU; varying float vAO; flat varying vec4 vC; uniform vec3 uPaint, uAccent, uGlow; uniform float uBrake, uHead;
void main() {
  vec3 N = normalize(vN), V = normalize(vW - uCamP), base = vC.rgb * vC.rgb, alb = base, emit = vec3(0); float k = vC.a, metal = 0., ro = .8, coat = 0.;
  if (k < .5) {} else if (k < 1.5) { alb = uPaint; ro = .32; coat = 1.; } else if (k < 2.5) { alb = uAccent; ro = .32; coat = 1.; } else if (k < 3.5) { ro = .1; coat = 1.8; } else if (k < 4.5) { metal = .85; ro = .28; coat = .4; } else if (k < 5.5) emit = vec3(.86, .94, 1.) * (.5 + 9. * uHead); else if (k < 6.5) emit = vec3(1., .02, .03) * (1.8 + 8. * uBrake); else if (k < 7.5) emit = vec3(1., .32, .03) * 1.6; else if (k < 8.5) emit = uGlow * 5.; else if (k < 9.5) ro = .9; else if (k < 10.5) { ro = .4; coat = .6; } else if (k < 11.5) emit = base * 5.;
  if (emit.r + emit.g + emit.b > 0.) { gl_FragColor = vec4(fogged(emit, vW), 1.); return; }
#ifdef CLOUD
  { float t = saturate(N.y * .35 + .65), s = max(dot(N, uSunD), 0.); vec3 c = uCloud * (.45 + .3 * t + .5 * s) * (.8 + .2 * vAO); float d = distance(vW, uCamP); gl_FragColor = vec4(mix(c, uFogC * 1.5 + uHorizon * .55, saturate((d - 500.) / 1500.) * .75), 1.); gl_FragColor.rgb = pack(gl_FragColor.rgb); return; }
#endif
#ifdef FAR
  { Lit l = probe(vW + N * .6); vec3 S = uSunC * sunny(vW + N * .3), E = diffuseOf(l, N) + S * max(dot(N, uSunD), 0.); if (k > 11.5 && k < 12.5) E += S * .3 * saturate(.5 - dot(N, uSunD)) + l.c * .25; gl_FragColor = vec4(fogged(alb * (1. - metal) * E * (.28 + .72 * vAO), vW), 1.); return; }      // a few pixels tall: no block edges, gloss or lamp shadows to see
#endif
  vec3 dp1 = dFdx(vW), dp2 = dFdy(vW); vec2 du1 = dFdx(vU), du2 = dFdy(vU); vec3 T = dp1 * du2.y - dp2 * du1.y; T = dot(T, T) > 1e-12 ? normalize(T) * sign(du1.x * du2.y - du1.y * du2.x + 1e-9) : vec3(1, 0, 0);
  vec3 B = cross(N, T); vec2 w = fwidth(vU); float fine = saturate(1.5 - 3. * max(w.x, w.y)); vec2 e = fract(vU) - .5, b = smoothstep(.36, .5, abs(e)) * fine; vec3 grade = vec3(1. + (h21(floor(vU) + floor(vW.y * 3.)) - .5) * (k > .5 && k < 10.5 ? .05 : .16) * fine);
  vec3 bt = dp2 * du1.x - dp1 * du2.x; if (dot(B, bt) * sign(du1.x * du2.y - du1.y * du2.x) < 0.) B = -B; vec3 n = normalize(N + (T * b.x * sign(e.x) + B * b.y * sign(e.y)) * .42); alb *= grade * (1. - .22 * max(b.x * b.x, b.y * b.y));
  float ao = .28 + .72 * vAO, nv = saturate(dot(n, -V)), sh = lampShadow(vW + N * .05), sun = sunny(vW + N * .15) * mix(1., sh, uShSun); Lit l = probe(vW + N * .6); l.c *= mix(sh * .85 + .15, 1., uShSun); vec3 S = uSunC * sun, E = diffuseOf(l, n) + carLights(vW, n) * .6 + S * max(dot(n, uSunD), 0.);
  if (k > 11.5 && k < 12.5) E += S * .3 * saturate(.5 - dot(n, uSunD)) + l.c * .25;                          // light through leaves
  vec3 f0 = mix(vec3(.04), alb, metal), col = alb * (1. - metal) * E * ao; vec3 H = normalize(uSunD - V);
  if (metal > 0. || coat > 0.) { float gloss = uPass > .5 ? 0. : 1.; vec3 R = reflect(V, n); if (metal > 0.) { vec3 env = gloss > .5 ? textureLod(uEnv, R, 1. + ro * 6.).rgb : l.c * .25 + .02; col += env * f0 * ao * 1.4 + f0 * E * .25 * ao; }
    if (gloss > .5) { float F = (.05 + .95 * pow(1. - nv, 5.)) * coat; col = col * (1. - min(F, .9) * .6) + textureLod(uEnv, R, .6).rgb * F * mix(ao, 1., .3) * 1.15; } col += (S * ggx(saturate(dot(n, H)), .16) * .03 + specOf(l, n, -V, .14) * .06) * coat * ao; }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- sky, rain, spray ----------
export const SKY_VS = /* glsl */`uniform float uMir; varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * vec3(1, uMir, 1), 1.); gl_Position = p.xyww; }`;
export const SKY_FS = /* glsl */`${COMMON} varying vec3 vD; uniform vec3 uSky, uGlow;
void main() { vec3 d = normalize(vD); float h = max(d.y, 0.), g = exp(-h * 5.); vec2 z = normalize(d.xz + 1e-6), w2 = vec2(2. * z.x * z.y, z.y * z.y - z.x * z.x), w3 = vec2(z.x * (3. - 4. * z.x * z.x), z.y * (4. * z.y * z.y - 3.)); vec3 glow = mix(vec3(.20, .06, .09), vec3(.05, .07, .20), .5 + .5 * dot(w2, vec2(.76484, .64422))); glow = mix(glow, vec3(.19, .03, .15), .35 + .35 * dot(w3, vec2(.54030, -.84147)));
  vec3 col = vec3(.006, .008, .018) + uSky * (1. - .45 * h) + uHorizon * g + glow * uGlow * g; float day = saturate(dot(uSky, vec3(1.)) * 1.2), side = saturate(dot(normalize(d.xz + 1e-5), normalize(uSunD.xz + 1e-5)) * .5 + .5); col += uSunC * .035 * g * side * side * day;
  if (day < 1. && h > 0.) { vec3 a = abs(d); vec2 q = (a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x : d.xy / a.z) * 150.; vec3 k = h23(floor(q) + floor(d.y * 3.) * 9.); vec2 e = abs(fract(q) - .5); col += step(.994, k.x) * step(max(e.x, e.y), .16 + .2 * k.y) * (.5 + .5 * sin(uTime * (1. + k.z * 2.) + k.y * 40.)) * (.4 + k.yzx) * saturate(h * 4.) * (1. - day); }
  if (dot(d, uSunD) > .6) { vec3 r = normalize(cross(vec3(0, 1, 0), uSunD)), u = cross(uSunD, r); vec2 m = vec2(dot(d, r), dot(d, u)) / max(dot(d, uSunD), .001) * 90., c = floor(m) + .5; float near = step(0., dot(d, uSunD)), shine = smoothstep(0., .25, max(uSunC.r, max(uSunC.g, uSunC.b))), disc = near * step(length(c), 5.6) * shine, crater = step(.72, h21(floor(c / 2.) + 3.)); vec3 tint = uSunC / max(max(uSunC.r, uSunC.g), max(uSunC.b, .001)); col = mix(col, tint * mix(1.5 - .5 * crater, 14., day), disc); col += tint * shine * near * exp(-max(0., length(m) - 5.) * .11) * mix(.10, .8, day); }
  gl_FragColor = vec4(pack(col), 1.); }`;
// three kinds of drop from one mesh: near streaks, a finer curtain further out, and splashes where they land
export const RAIN_VS = /* glsl */`${COMMON} attribute vec3 aSeed; uniform vec3 uVel; uniform float uAmt; varying vec4 vC; varying vec3 vX;
void main() { float kind = fract(aSeed.x * 91.7 + aSeed.y * 37.3), gust = sin(uTime * .31) + sin(uTime * .83 + 2.); vec3 p, q, v; float d, a; vX = vec3(position.xy, 0.);
  if (kind > .3) { bool near = kind > .62; vec3 box = near ? vec3(30., 16., 30.) : vec3(84., 34., 84.), fall = vec3(1.6 + gust * 1.3, -15., .8 - gust), o = uCamP - box * .5; p = mod(aSeed * box + vec3(1.6, -15., .8) * uTime - o, box) + o; vec3 dir = fall - uVel;
    v = normalize(p - uCamP); d = distance(p, uCamP); q = p + dir * .016 * position.y + normalize(cross(dir, v)) * position.x * max(.003, d * .0011); a = near ? smoothstep(.8, 2.4, d) * smoothstep(15., 9., d) * .42 : smoothstep(9., 15., d) * smoothstep(42., 28., d) * .24; }
  else { float n = uTime * (2.4 + aSeed.z) + aSeed.y * 9., t = fract(n); vec2 s = fract(aSeed.xz + h23(vec2(floor(n), aSeed.y * 977.)).xy), o = uCamP.xz - 24.; p = vec3(mod(s.x * 48. - o.x, 48.) + o.x, 0., mod(s.y * 48. - o.y, 48.) + o.y); v = normalize(p - uCamP); d = distance(p, uCamP);
    float size = .035 + .045 * fract(aSeed.z * 7.); q = p + normalize(cross(vec3(0, 1, 0), v)) * position.x * size + vec3(0, (position.y + 1.) * size * .8, 0); vX.z = .02 + t; a = smoothstep(24., 10., d) * (1. - t) * .5; }
  vec3 c = lampsAt(p + vec3(0, .8, 0)) * 1.1 + uAmb * .012 + uSunC * .02 + carLights(p, -v) * .7; vC = vec4(pack(c), uAmt * a * step(-.1, p.y)); gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.); }`;
export const RAIN_FS = `precision highp float; varying vec4 vC; varying vec3 vX; void main() { float a = 1. - smoothstep(.55, 1., abs(vX.x));
  if (vX.z > 0.) { vec2 g = (floor(vX.xy * vec2(4.5, 4.)) + .5) / vec2(4.5, 4.); float t = vX.z, y = g.y * .5 + .5, r = abs(g.x), arc = t * 2.6 * (1. - t) * (1. - .5 * r); a = step(abs(r - (.2 + t * .8)), .17) * step(abs(y - arc - .1), .17) + step(r, .15) * step(y, .5 - t); }      // a crown of small blocks
  gl_FragColor = vec4(vC.rgb * vC.a * min(a, 1.), 1.); }`;
export const PUFF_VS = /* glsl */`${COMMON} attribute vec4 aP, aQ; varying vec3 vC;      // aP place and size, aQ colour and how much it glows
void main() { float t = aP.x * 3. + aP.z * 2. + aP.w * 9.; float c = cos(t), s = sin(t); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c); vec3 n = R * normal, p = aP.xyz + R * position * aP.w * smoothstep(1.2, 5., distance(aP.xyz, uCamP)); Lit l = probe(aP.xyz); vec3 E = min(diffuseOf(l, n) + carLights(aP.xyz, n) * .4, vec3(3.)) + uSunC * (max(dot(n, uSunD), 0.) * .8 + .1) * sunny(aP.xyz + vec3(0, .3, 0)); vC = pack(mix(aQ.rgb * E * (.7 + .3 * n.y), aQ.rgb * 9., aQ.w)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
export const PUFF_FS = `precision highp float; varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.); }`;

// ---------- screen passes ----------
export const FS_VS = `varying vec2 vU; void main() { vU = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
export const VOLUME_FS = /* glsl */`${COMMON} varying vec2 vU; uniform sampler2D uDepth; uniform mat4 uInvVP; uniform float uSteps; uniform vec4 uBeamP[${BEAMS}], uBeamC[${BEAMS}], uBeamD[${BEAMS}];
float dust(vec3 p) { return .55 + .9 * vn(p.xz * .35 + vec2(uTime * .22, p.y * .3 - uTime * .1)); }
/** Light seen in the air inside a cone: find where the view ray crosses it, then look at a few points in between. */
float cone(vec3 r, float D, float j, vec3 a, vec3 d, float wide, float reach, bool own) {
  vec3 q = uCamP - a; float rd = dot(r, d), qd = dot(q, d), c2 = wide * wide, A = rd * rd - c2, B = rd * qd - c2 * dot(r, q), h = B * B - A * (qd * qd - c2 * dot(q, q)); if (h <= 0.) return 0.; if (abs(A) < 1e-4) A = 1e-4; if (abs(rd) < 1e-4) rd = 1e-4;
  h = sqrt(h); vec2 k = vec2(-B - h, -B + h) / A, s = vec2(-qd, reach - qd) / rd; k = vec2(min(k.x, k.y), max(k.x, k.y)); if (A > 0.) k = rd > 0. ? vec2(k.y, 1e4) : vec2(-1e4, k.x);
  float lo = max(max(k.x, min(s.x, s.y)), 0.), hi = min(min(k.y, max(s.x, s.y)), D); if (hi <= lo) return 0.; float o = 0.;
  for (float i = 0.; i < 5.; i++) { vec3 p = q + r * mix(lo, hi, (i + j) / 5.); float d2 = dot(p, p), up = dot(p, d), l = smoothstep(wide, mix(wide, 1., .7), up / sqrt(d2)) * (1. - up / reach) / (d2 * .12 + 1.);
    if (own && uShHead > .5) { vec4 c = uShHM * vec4(p + a, 1.); vec3 e = c.xyz / c.w; if (c.w > 0. && max(abs(e.x), abs(e.y)) < 1.) l *= textureLod(uShH, e * .5 + vec3(.5, .5, .4994), 0.); }
    o += l * dust(p + a); }
  return o * (hi - lo) / 5.;
}
void main() { float z = texture(uDepth, vU).r; vec4 w = uInvVP * vec4(vU * 2. - 1., z * 2. - 1., 1.); vec3 e = w.xyz / w.w, r = e - uCamP; float D = length(r); r /= D; float M = min(D, 170.), j, mu = dot(r, uSunD); vec3 S = vec3(0); float T = 1., prev = 0., beam = (.0034 + .001 * pow(mu * .5 + .5, 3.)) * (.6 + .4 * uFogD); vec3 su = normalize(cross(uSunD, vec3(.01, 1, 0))), sv = cross(uSunD, su);
  ivec2 b = ivec2(gl_FragCoord.xy) & 3, x = b ^ b.yx; j = (float((x.x & 1) << 3 | (b.y & 1) << 2 | (x.x & 2) | (b.y & 2) >> 1) + .5) / 16.;      // sixteen neighbours each look at different depths; the next pass averages them, so there is no grain
 
  for (float i = 0.; i < uSteps; i++) { float a = (i + j) / uSteps, t = M * a * (.35 + .65 * a), dt = t - prev; prev = t; vec3 p = uCamP + r * t; if (p.y < -.2) break; float rho = (.0022 + .0062 * exp(-max(p.y, 0.) * .16) * (.55 + .9 * vn(p.xz * .07 + vec2(uTime * .25, p.y * .1)))) * uFogD;
    vec3 c = lampsAt(p) * .13 + uFogC; S += T * dt * uSunC * sunny(p) * beam * exp(-t * .02) * smoothstep(.64, .78, vn(vec2(dot(p, su), dot(p, sv)) * .16 + uTime * .02));      // gaps between clouds and roofs split the light into shafts

    float q = exp(-rho * dt); S += T * (1. - q) * c; T *= q; }
  float air = (.7 + .3 * uFogD) * (1. + min(uAmb.g * .07, 1.2)); for (int i = 0; i < ${BEAMS}; i++) if (uBeamC[i].w > 0.) S += uBeamC[i].rgb * uBeamC[i].w * uLamp * air * .10 * cone(r, D, j, uBeamP[i].xyz, uBeamD[i].xyz, uBeamD[i].w, uBeamP[i].w, false);
  for (int i = 0; i < ${NCARS}; i++) { vec4 a = uCarA[i], b = uCarB[i]; if (b.w > .5 && b.z > .02) S += vec3(1., .95, .86) * b.z * .12 * air * cone(r, D, j, vec3(a.x + a.z * 1.9, .66, a.y + a.w * 1.9), normalize(vec3(a.z, -.035, a.w)), .955, 42., i == 0); }
  if (D > M) { float q = exp(-(min(D, 1100.) - M) * .0024 * uFogD * exp(-max(uCamP.y + r.y * min(D, 700.), 0.) * .006)); S += T * (1. - q) * (uFogC * 1.5 + uHorizon * .6 + vec3(.03, .016, .010) * exp(-max(r.y, 0.) * 9.)); T *= q; }
  gl_FragColor = vec4(S, T); }`;
/** Averages the sixteen neighbours that looked at different depths, but never across an edge. */
export const CALM_FS = `precision highp float; varying vec2 vU; uniform sampler2D uTex, uDepth; uniform vec2 uPx; uniform float uNear, uFar;
float lin(vec2 u) { return uNear * uFar / (uFar - textureLod(uDepth, u, 0.).r * (uFar - uNear)); }
void main() { float z = lin(vU), w = 0.; vec4 s = vec4(0); for (float y = -1.5; y < 2.; y++) for (float x = -1.5; x < 2.; x++) { vec2 u = vU + (vec2(x, y) + .5) * uPx; float k = 1. / (.04 + abs(lin(u) - z) / z); s += textureLod(uTex, u, 0.) * k; w += k; } gl_FragColor = s / w; }`;
export const DOWN_FS = `precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; uniform float uFirst, uFloor;      // first step: undo the squeeze and keep only what glows
vec3 s(float x, float y) { vec3 c = texture2D(uTex, vU + vec2(x, y) * uPx).rgb; return c; }
void main() { vec3 c = s(0., 0.) * .125 + (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * .125 + (s(-2., 0.) + s(2., 0.) + s(0., -2.) + s(0., 2.)) * .0625 + (s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * .03125;
  if (uFirst > .5) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(uFloor, uFloor + .28, m) / max(1. - m, .06); } gl_FragColor = vec4(c, 1.); }`;
export const UP_FS = `precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; uniform float uGain;
vec3 s(float x, float y) { return texture2D(uTex, vU + vec2(x, y) * uPx).rgb; } void main() { gl_FragColor = vec4((s(0., 0.) * 4. + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) / 16. * uGain, 1.); }`;
// fog, glow, lens drops and tone map in one go
export const FINAL_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex, uBloom, uFog, uDepth; uniform float uTime, uExposure, uGlowAmt, uWet, uFade, uNear, uFar; uniform vec2 uRes, uFogRes;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float lin(vec2 u) { return uNear * uFar / (uFar - textureLod(uDepth, u, 0.).r * (uFar - uNear)); }
// Khronos PBR Neutral: keeps neon hues where ACES turns red to orange (see docs/research/lighting.md)
vec3 neutral(vec3 c) { float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); if (p < .76) return c; float d = .24, n = 1. - d * d / (p + d - .76); c *= n / p; float g = 1. - 1. / (.07 * (p - n) + 1.); return mix(c, vec3(n), g); }
void main() { vec2 u = vU, d = u - .5; float r2 = dot(d, d);
  if (uWet > 0.) { vec2 g = u * vec2(uRes.x / uRes.y, 1.) * 9.; g.y += uTime * .12; vec2 i = floor(g), e = fract(g) - .5; float h = h21(i), k = h21(i + 7.); vec2 c = e - (vec2(h, k) - .5) * .6; float l = length(c * vec2(1.25, 1.)), rad = .05 + .07 * k, on = step(.86, h21(i + 3.)) * smoothstep(.10, .24, r2); if (l < rad) u -= c / rad * .03 * on * uWet; }
  vec3 c = textureLod(uTex, u, 0.).rgb; c /= max(1. - max(c.r, max(c.g, c.b)), .015);
  // the fog is drawn small; take the four nearest samples and trust those at the same distance
  float z = lin(u), w = 0.; vec4 F = vec4(0); vec2 q = u * uFogRes - .5, i = floor(q), f = q - i; for (int k = 0; k < 4; k++) { vec2 o = vec2(k & 1, k >> 1), t = (i + o + .5) / uFogRes, b = mix(1. - f, f, o); float a = (b.x * b.y + .02) / (.03 + abs(lin(t) - z) / z); F += textureLod(uFog, t, 0.) * a; w += a; } F /= w;
  c = c * F.a + F.rgb + textureLod(uBloom, u, 0.).rgb * uGlowAmt; c *= uExposure * (1. - r2 * .34);
  c = neutral(c); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .38); c = max(mix(vec3(dot(c, vec3(.299, .587, .114))), c, 1.16), 0.); c += (h21(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .006; gl_FragColor = vec4(c * uFade, 1.); }`;

// Drawing below screen size: rebuild edges along their own direction, then sharpen. After AMD FidelityFX Super Resolution 1 (MIT licence).
export const UPSCALE_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uIn;
float L(vec3 c) { return c.g + .5 * (c.r + c.b); }
void look(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) { vec2 g = vec2(d - b, e - a), m = max(vec2(abs(d - c), abs(e - c)), vec2(abs(c - b), abs(c - a))); dir += g * w; vec2 l = clamp(abs(g) / max(m, 1e-5), 0., 1.); len += dot(l * l, vec2(w)); }
void add(inout vec4 s, vec2 o, vec2 dir, vec2 len, float lob, float clp, vec3 c) { vec2 v = vec2(dot(o, dir), dot(o, vec2(-dir.y, dir.x))) * len; float d = min(dot(v, v), clp), b = .4 * d - 1., a = lob * d - 1.; b *= b; a *= a; float w = (1.5625 * b - .5625) * a; s += vec4(c * w, w); }
void main() { vec2 p = vU * uIn - .5, f = floor(p); p -= f; ivec2 i = ivec2(f), hi = ivec2(uIn) - 1;
#define T(x, y) texelFetch(uTex, clamp(i + ivec2(x, y), ivec2(0), hi), 0).rgb
  vec3 b = T(0, -1), c = T(1, -1), e = T(-1, 0), F = T(0, 0), g = T(1, 0), h = T(2, 0), I = T(-1, 1), j = T(0, 1), k = T(1, 1), l = T(2, 1), n = T(0, 2), o = T(1, 2);
  float bL = L(b), cL = L(c), eL = L(e), fL = L(F), gL = L(g), hL = L(h), iL = L(I), jL = L(j), kL = L(k), lL = L(l), nL = L(n), oL = L(o); vec2 dir = vec2(0); float len = 0.;
  look(dir, len, (1. - p.x) * (1. - p.y), bL, eL, fL, gL, jL); look(dir, len, p.x * (1. - p.y), cL, fL, gL, hL, kL); look(dir, len, (1. - p.x) * p.y, fL, iL, jL, kL, nL); look(dir, len, p.x * p.y, gL, jL, kL, lL, oL);
  float r = dot(dir, dir); dir = r < 3e-5 ? vec2(1, 0) : dir / sqrt(r); len *= .5; len *= len; float st = 1. / max(abs(dir.x), abs(dir.y)), lob = .5 - .29 * len, clp = 1. / lob; vec2 l2 = vec2(1. + (st - 1.) * len, 1. - .5 * len); vec4 s = vec4(0);
#define A(x, y, c) add(s, vec2(x, y) - p, dir, l2, lob, clp, c);
  A(0, -1, b) A(1, -1, c) A(-1, 1, I) A(0, 1, j) A(0, 0, F) A(-1, 0, e) A(1, 1, k) A(2, 1, l) A(2, 0, h) A(1, 0, g) A(1, 2, o) A(0, 2, n)
  gl_FragColor = vec4(clamp(s.rgb / s.w, min(min(F, g), min(j, k)), max(max(F, g), max(j, k))), 1.); }`;
export const SHARPEN_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform float uSharp;
void main() { ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(uTex, 0) - 1;
#define T(x, y) texelFetch(uTex, clamp(p + ivec2(x, y), ivec2(0), hi), 0).rgb
  vec3 b = T(0, -1), d = T(-1, 0), e = T(0, 0), f = T(1, 0), h = T(0, 1), lo = min(min(b, d), min(f, h)), hi4 = max(max(b, d), max(f, h)), k = max(-min(lo, e) / max(4. * hi4, 1e-4), (1. - max(hi4, e)) / min(4. * lo - 4., -1e-4));
  float a = max(-.1875, min(max(k.r, max(k.g, k.b)), 0.)) * uSharp; gl_FragColor = vec4(((b + d + f + h) * a + e) / (4. * a + 1.), 1.); }`;
