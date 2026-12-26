// All GLSL. Every surface shares COMMON: baked light volume, headlights, shadows, wetness and fog, so the whole scene agrees on its lighting.
import { BOUNDS, VOL } from './world.js';
const f = n => Number(n).toFixed(4);
export const NCARS = 6;

export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2DArray;
#define saturate(x) clamp(x, 0., 1.)
uniform sampler3D uVolC, uVolD; uniform sampler2DArray uAlb, uNR; uniform samplerCube uEnv; uniform sampler2D uShL, uShH;
uniform mat4 uShLM, uShHM; uniform vec3 uCamP, uFogC, uAmb; uniform float uTime, uPass, uShade, uFogD;      // uPass 0 main, 1 mirror, 2 cube
uniform vec4 uCarA[${NCARS}], uCarB[${NCARS}];                                          // A: x z yaw headlight, B: brake length glow active
uniform vec3 uShLD;
const vec3 V0 = vec3(${f(BOUNDS.x0)}, 0., ${f(BOUNDS.z0)}), VS = vec3(${f(VOL.nx * VOL.cell)}, ${f(VOL.ny * VOL.step)}, ${f(VOL.nz * VOL.cell)});
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h23(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float vn(vec2 p) { vec2 i = floor(p), w = fract(p); w = w * w * (3. - 2. * w); return mix(mix(h21(i), h21(i + vec2(1, 0)), w.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), w.x), w.y); }
float fbm(vec2 p) { return vn(p) * .5 + vn(p * 2.03 + 7.) * .27 + vn(p * 4.1 + 3.) * .15 + vn(p * 8.3) * .08; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

struct Lit { vec3 c, d; float k; };
Lit probe(vec3 p) {
  vec3 u = (p - V0) / VS; Lit l; l.c = texture(uVolC, u).rgb; vec3 d = texture(uVolD, u).xyz; float m = length(d);
  l.c *= saturate(2.2 - p.y / VS.y * 1.2) * step(0., u.x) * step(u.x, 1.) * step(0., u.z) * step(u.z, 1.); l.d = m > .001 ? d / m : vec3(0, 1, 0); l.k = saturate(m); return l;
}
vec3 ambient(vec3 n) { return mix(vec3(.026, .020, .030), vec3(.018, .028, .050), n.y * .5 + .5) * uAmb; }
vec3 diffuseOf(Lit l, vec3 n) { return l.c * ((1. - l.k) * .42 + l.k * max(dot(n, l.d), 0.) + .06) + ambient(n); }
float ggx(float nh, float r) { float a = r * r, d = nh * nh * (a * a - 1.) + 1.; return a * a / (3.1416 * d * d); }
vec3 specOf(Lit l, vec3 n, vec3 v, float r) { r = clamp(r + (1. - l.k) * .35, .08, 1.); vec3 h = normalize(l.d + v); return l.c * l.k * ggx(saturate(dot(n, h)), r) * saturate(dot(n, l.d)) * .25 / max(.15, dot(n, v)); }

float pcf(sampler2D t, vec3 c, float b) { if (any(lessThan(c, vec3(0))) || any(greaterThan(c, vec3(1)))) return 1.; float s = 0., a = ign(gl_FragCoord.xy) * 6.283; vec2 px = 1.4 / vec2(textureSize(t, 0));
  for (int i = 0; i < 5; i++) { float q = a + float(i) * 2.4, r = sqrt(float(i) + .5); s += step(c.z - b, texture(t, c.xy + vec2(cos(q), sin(q)) * r * px).r); } return s / 5.; }
float lampShadow(vec3 p) { if (uShade < .5 || uPass > .5) return 1.; vec4 c = uShLM * vec4(p, 1.); vec3 q = c.xyz * .5 + .5; vec2 e = abs(c.xy); float fade = smoothstep(1., .75, max(e.x, e.y)); return mix(1., pcf(uShL, q, .0025), fade); }
// headlights, brake glow and underglow of every nearby car
vec3 carLights(vec3 p, vec3 n) {
  vec3 o = vec3(0);
  for (int i = 0; i < ${NCARS}; i++) {
    vec4 a = uCarA[i], b = uCarB[i]; if (b.w < .5) continue; vec2 fw = vec2(sin(a.z), cos(a.z)), q = p.xz - a.xy; float al = dot(q, fw), la = dot(q, vec2(-fw.y, fw.x)); if (al < -16. || al > 90. || abs(la) > 30.) continue;
    if (al > 1.6 && a.w > 0.) { vec3 L = vec3(a.x, .62, a.y); L.xz += fw * 2.1; vec3 v = p - L; float d2 = dot(v, v), d = sqrt(d2); v /= d; float ca = dot(v.xz, fw), sd = dot(v.xz, vec2(-fw.y, fw.x)), up = v.y;
      float cone = smoothstep(.80, .985, ca) * smoothstep(.055, -.02, up - max(0., sd) * .06) * (.35 + .65 * smoothstep(-.4, -.02, up)); float sh = 1.;
      if (i == 0 && uShade > .5 && uPass < .5) { vec4 c = uShHM * vec4(p + n * .03, 1.); if (c.w > 0.) sh = pcf(uShH, c.xyz / c.w * .5 + .5, .0006); }
      o += vec3(1., .95, .86) * a.w * cone * sh * 420. / (d2 + 12.) * exp(-d * .012) * (max(dot(n, -v), 0.) * .92 + .08); }
    vec3 T = vec3(a.x, .75, a.y); T.xz -= fw * (b.y + .15); vec3 v = T - p; float d2 = dot(v, v); if (al < -1.2) o += vec3(1., .035, .02) * (.5 + b.x * 3.6) * (max(dot(n, normalize(v)), 0.) * .8 + .2) / (d2 + .7) * smoothstep(-1.2, -2.2, al);
  } return o;
}
float carOcclusion(vec3 p) { float o = 1.; for (int i = 0; i < ${NCARS}; i++) { vec4 a = uCarA[i]; if (uCarB[i].w < .5) continue; vec2 fw = vec2(sin(a.z), cos(a.z)), q = p.xz - a.xy; if (dot(q, q) > 16.) continue; vec2 e = abs(vec2(dot(q, vec2(-fw.y, fw.x)), dot(q, fw))) - vec2(.72, uCarB[i].y - .45); float d = length(max(e, 0.)) + min(max(e.x, e.y), 0.); o *= 1. - .93 * smoothstep(.62, -.25, d); } return o; }
vec3 fogged(vec3 c, vec3 p) { if (uPass < .5) return c; float d = distance(p, uCamP), t = exp(-d * .0042 * uFogD * exp(-max(p.y, 0.) * .008)); return mix(uFogC * 1.6 + vec3(.03, .016, .008) * exp(-max(p.y, 0.) * .03), c, t); }
vec4 surf(vec2 uv, float layer, out vec3 nr) { nr = texture(uNR, vec3(uv, layer)).xyz; vec3 a = texture(uAlb, vec3(uv, layer)).rgb; return vec4(a * a, nr.z); }
vec3 bend(vec3 N, vec3 T, vec3 nr, float s) { vec3 B = cross(N, T); vec2 k = (nr.xy * 2. - 1.) * s; return normalize(N + T * k.x + B * k.y); }
`;

const VHEAD = /* glsl */`uniform float uMir; varying vec3 vW, vN;
vec4 place(vec4 wp) { vW = vec3(wp.x, wp.y * uMir, wp.z); return projectionMatrix * viewMatrix * wp; }`;

// ---------- buildings and every box-shaped prop ----------
export const BOX_VS = /* glsl */`${VHEAD}
attribute vec4 aPos, aDim, aTint; varying vec2 vU; varying vec3 vT; flat varying vec4 vI, vF;
void main() {
  vec3 l = position * vec3(aDim.x * 2., aDim.y, aDim.z * 2.); l.y += aDim.y * .5; float c = cos(aPos.w), s = sin(aPos.w); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c);
  vec3 n = normal, t = abs(n.x) > .5 ? vec3(0, 0, -n.x) : vec3(n.z + abs(n.y), 0, 0); float w = abs(n.x) > .5 ? aDim.z : aDim.x;
  vN = R * n; vT = R * t; vU = vec2(dot(l, t) + w, abs(n.y) > .5 ? l.z : l.y); vI = vec4(w * 2., aDim.y, aDim.w, aTint.w); vF = vec4(aTint.rgb, aPos.y);
  gl_Position = place(modelMatrix * vec4(R * l + aPos.xyz, 1.));
}`;
export const BOX_FS = /* glsl */`${COMMON}
varying vec3 vW, vN, vT; varying vec2 vU; flat varying vec4 vI, vF;
// a furnished room behind each pane, found by intersecting the view ray with the room's walls
vec3 room(vec2 p, vec2 size, float depth, vec3 d, vec3 id, vec3 tint, float shop) {
  vec3 q = vec3(p, 0.), far = vec3(d.x > 0. ? size.x : 0., d.y > 0. ? size.y : 0., depth), t = (far - q) / d; float m = min(t.x, min(t.y, t.z)); vec3 h = q + d * m, wall = mix(vec3(.55, .47, .38), id, .16), c; bool shelf = shop > .5 && m != t.y;
  float lamp = 1.1 / (1. + .35 * dot(h - vec3(size.x * .5, size.y, depth * .45), h - vec3(size.x * .5, size.y, depth * .45)));
  if (shelf || m == t.z) { if (m != t.z) h.x = h.z; c = wall; vec2 g = h.xy / vec2(shop > .5 ? .42 : 1.1, shop > .5 ? .55 : size.y); vec3 k = h23(floor(g) + id.xy * 57.); vec2 e = fract(g);
      if (shop > .5) { float ty = h11(id.x * 31. + id.y * 7.), gd = .4 + .6 * step(.5, h11(floor(g.y) + id.x * 9.)); vec3 item = mix(vec3(dot(k, vec3(.33))), k, ty < .3 ? .8 : .22) * (ty < .3 ? 1.1 : .75) * gd, stock = mix(vec3(.035), item + .03, step(.14, e.x) * step(.2, e.y) * step(e.y, .5 + .45 * k.z) * step(h.y, 2.5)); vec3 plain = wall * .55 + vec3(.5, .3, .16) * step(h.y, 1.05) * .5; plain = mix(plain, k * k * 1.6, step(1.4, h.y) * step(h.y, 2.3) * step(.55, k.x) * step(.1, e.x)); c = (ty < .62 ? stock : plain) + step(2.62, h.y) * step(h.y, 2.7) * 1.4; } else c *= mix(1., .28, step(h.y, .6 + k.x * 1.5) * step(.4, k.y)); }
  else if (m == t.y) { if (d.y > 0.) { c = vec3(.7); vec2 g = abs(fract(h.xz / vec2(1.8, 1.6)) - .5); c += tint * 5. * step(g.x, .34) * step(g.y, .08); } else c = wall * vec3(.45, .38, .32); }
  else c = wall * .72;
  return c * tint * (lamp + .16);
}
void main() {
  vec3 N = normalize(vN), T = normalize(vT), V = normalize(vW - uCamP); float st = floor(vI.z), shop = step(.25, fract(vI.z)), sd = vI.w; vec3 emit = vec3(0);
  if (st > 19.) { gl_FragColor = vec4(fogged(vF.rgb, vW), 1.); return; }
  float layer = st < 1. ? 3. : st < 2. ? 4. : st < 3. ? 6. : st < 4. ? 2. : st < 5. ? 7. : st < 11. ? 3. : st < 12. ? 4. : 5.; vec3 tone = st > 9. ? vF.rgb : vec3(.62) + .5 * h23(vec2(sd * 91., 3.)); if (st > .5 && st < 1.5) tone = vec3(.16, .18, .21);
  float glass = 0., wet = .35, open = 1.; vec3 inside = vec3(0); vec2 uv = vU; float v = vU.y;
  if (st < 9. && abs(N.y) < .5) {
    float base = shop > .5 ? 5. : 0., wp = st < 1. ? 3.1 : st < 2. ? 1.55 : st < 3. ? 2.6 : st < 4. ? 4.2 : 2.2, fh = st < 1. ? 3.5 : st < 2. ? 3.8 : st < 3. ? 3.4 : st < 4. ? 4. : 3.6;
    vec4 r = st < 1. ? vec4(.2, .80, .26, .82) : st < 2. ? vec4(.03, .97, .12, .97) : st < 3. ? vec4(.27, .73, .24, .8) : st < 4. ? vec4(.08, .92, .42, .78) : vec4(.09, .91, .2, .84);
    float count = max(1., floor(vI.x / wp)); wp = vI.x / count; bool ground = shop > .5 && v < base && abs(vF.w) < .1; vec2 size = vec2(wp, fh), g;
    if (ground) { count = max(1., floor(vI.x / 5.2)); size = vec2(vI.x / count, base); r = vec4(.045, .955, .07, .74); }
    g = vec2(uv.x, v - (ground ? 0. : base)) / size; vec2 id = floor(g), e = fract(g), w = fwidth(g); vec3 k = h23(id + sd * 173.); float blur = smoothstep(.45, 1.1, max(w.x, w.y));
    float in4 = smoothstep(r.x - w.x, r.x + w.x, e.x) * smoothstep(r.y + w.x, r.y - w.x, e.x) * smoothstep(r.z - w.y, r.z + w.y, e.y) * smoothstep(r.w + w.y, r.w - w.y, e.y); in4 *= step(v, vI.y - .4);
    float area = (r.y - r.x) * (r.w - r.z), lit = ground ? step(.16, k.x) : step(k.x, st < 1. ? .40 : st < 2. ? .10 + .55 * step(.62, h21(vec2(id.y, sd * 91.))) : .30);
    glass = mix(in4, area, blur); if (ground && k.x < .16) { layer = 5.; glass = 0.; tone = vec3(.5); }
    vec3 lamp = ground ? mix(vF.rgb, vec3(1., .8, .58), .45) * 1.7 : mix(vec3(1., .62, .3), mix(vec3(.8, .92, 1.), vF.rgb, .25), step(st < 1. ? .78 : .35, k.y)) * (.5 + .9 * k.z);
    if (lit > .5) {
      vec3 d = vec3(dot(V, T), V.y, max(.02, -dot(V, N)));
      if (blur < .98 && uPass < .5) { inside = room(e * size, size, ground ? 6. : 4.2, d, h23(id * 1.7 + sd * 31.), lamp, ground ? 1. : 0.); if (!ground && k.y > .45 && k.y < .72) inside = lamp * vec3(.5, .42, .34) * (.55 + .3 * sin(e.x * size.x * 26.)) * (.5 + .5 * e.y); }
      inside = mix(inside, lamp * .42, uPass > .5 ? 1. : blur); }
    inside = mix(inside, lamp * .42 * (ground ? .8 : .34), blur * .6);
    if (!ground) { float bar = min(abs(e.x - (st > 1.5 && st < 2.5 ? .5 : mix(r.x, r.y, .62))) * size.x, st < 1.5 && st > .5 ? 9. : abs(e.y - mix(r.z, r.w, .7)) * size.y); glass *= 1. - (1. - smoothstep(.025, .025 + w.x * size.x, bar)) * (1. - blur); } else glass *= 1. - (1. - smoothstep(.03, .03 + w.x * size.x, abs(e.x - .5) * size.x)) * (1. - blur);
    if (st > .5 && st < 1.5 && !ground) { float mull = smoothstep(.02, .0, abs(e.y - .12)); glass *= 1. - mull * .6; }
    // recess shading round the openings and a ledge line per floor
    vec2 dd = min(abs(e - r.xz), abs(e - r.yw)) * size; open = mix(1., .55 + .45 * smoothstep(0., .22, min(dd.x, dd.y)), (1. - glass) * (1. - blur)); if (!ground) open *= .82 + .18 * smoothstep(0., .1, e.y); wet = .35 + .5 * smoothstep(3., 0., v);
  }
  vec3 nr; vec4 a = surf(uv / (layer > 5.5 && layer < 6.5 ? 1.5 : 3.), layer, nr); vec3 n = bend(N, T, nr, .9); float dist = distance(vW, uCamP); n = normalize(mix(n, N, saturate(dist / 90.)));
  float grime = .55 + .55 * vn(vec2(uv.x * 1.7, uv.y * .22) + sd * 40.); vec3 alb = a.rgb * tone * grime * open; alb *= mix(1., .62, wet); if (abs(N.y) < .5) alb *= .6 + .4 * smoothstep(0., 1.2, vW.y);
  Lit l = probe(vW + N * 2.1); l.c *= lampShadow(vW + N * .05); vec3 col = alb * (diffuseOf(l, n) + carLights(vW, n)); float ro = mix(a.a, .3, wet * .6); if (dist < 70.) col += specOf(l, n, -V, ro) * .12;
  vec3 R = reflect(V, mix(n, N, max(glass, .4))); float fr = .045 + .9 * pow(1. - saturate(dot(-V, N)), 5.);
  if (uPass < .5) { vec3 env = textureLod(uEnv, R, 2.2).rgb; col = mix(col, inside * .92 + env * fr * 1.4 + vec3(.004, .005, .008), glass); if (st > 10.5) col += env * fr * .25; } else col = mix(col, inside, glass);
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
  if (vI.w < .5) { Lit l = probe(vW + vN * 2.); col = vec3(.06) * diffuseOf(l, vN) + (vI.z < .5 ? vF.rgb * .10 : vec3(.01)); }
  else if (vI.z < .5) { float t = texture(uAtlas, mix(vR.xy, vR.zw, vU)).r; vec3 rgb = texture(uAtlas, mix(vR.xy, vR.zw, vU)).rgb; float board = step(.001, abs(rgb.r - rgb.g) + abs(rgb.g - rgb.b)); float fl = vF.w > .93 ? .55 + .45 * smoothstep(.35, .5, vn(vec2(uTime * 1.6, vF.w * 99.))) : 1.;
      col = vF.r == vF.g && vF.g == vF.b ? rgb * rgb * vF.rgb * 2.4 : (vF.rgb * t * t * 3.4 + vF.rgb * vF.rgb * t * .5 + vec3(.55) * pow(t, 6.)) * fl; }
  else if (vI.z < 1.5) { float k = uTime / 9. + vF.w * 13., a = mod(floor(k), 4.), m = fract(k); vec2 u = vU; float wipe = step(1. - smoothstep(.95, 1., m), fract(u.y * 9.)); a = mod(a + wipe, 4.); u.x = clamp(u.x + .012 * sin(u.y * 9. + uTime * .7), 0., 1.);
      vec3 c = textureLod(uAtlas, vec2((a + u.x * .996 + .002) * .25, u.y * .249 + .0005), 0.).rgb; vec2 px = vU * vI.xy * 22.; vec2 g = abs(fract(px) - .5); float dots = mix(1., smoothstep(.5, .22, length(g)) * 1.9, fade); col = c * c * mix(2.6, 1.3, smoothstep(.5, 1., min(c.r, min(c.g, c.b)))) * dots * (.9 + .1 * sin(vU.y * 30. - uTime * 3.)); }
  else { float dir = vF.w > .5 ? 1. : -1., x = vU.x * vI.x * dir, y = abs(vU.y - .5) * vI.y; float s = fract((x + y * 1.1) / .86 - uTime * .55 * 1.); float on = smoothstep(.0, .04, s) * smoothstep(.46, .42, s); col = mix(vec3(.012), vF.rgb * 3.6, on); }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- barriers, pavements, viaduct, poles, cables ----------
export const MESH_VS = /* glsl */`${VHEAD}
attribute vec2 aMat; attribute vec3 aCol; varying vec2 vU, vM; varying vec3 vC; void main() { vN = normal; vU = uv; vM = aMat; vC = aCol; gl_Position = place(modelMatrix * vec4(position, 1.)); }`;
export const MESH_FS = /* glsl */`${COMMON}
varying vec3 vW, vN, vC; varying vec2 vU, vM;
void main() {
  vec3 N = normalize(vN), V = normalize(vW - uCamP); if (vM.y > 0.) { float seg = smoothstep(.0, .03, abs(fract(vU.x / 4.) - .5) - .02); gl_FragColor = vec4(fogged(vC * vM.y * (.25 + .75 * seg), vW), 1.); return; }
  vec3 T = normalize(abs(N.y) > .9 ? vec3(1, 0, 0) : cross(vec3(0, 1, 0), N)); vec2 uv = abs(N.y) > .9 ? vW.xz / 3. : vec2(vU.x, vW.y) / 2.4; vec3 nr; vec4 a = surf(uv, floor(vM.x + .5), nr); vec3 n = bend(N, T, nr, .8);
  float up = saturate(N.y), grime = .6 + .5 * vn(vec2(vU.x * .9, vW.y * 2.)); vec3 alb = a.rgb * vC * grime * .72; if (up < .5 && vW.y < 1.) { float st = step(.5, fract(vU.x / 24.)); alb = mix(alb, mix(vec3(.55, .10, .06), vec3(.5), step(.5, fract(vU.x / 3. + vW.y * .6))) * grime, .55 * step(.5, fract(vU.x / 96.)) * smoothstep(.2, .3, vW.y) * smoothstep(.74, .70, vW.y)); }
  Lit l = probe(vW + N * 1.2); l.c *= lampShadow(vW + N * .04); vec3 col = alb * (diffuseOf(l, n) + carLights(vW, n)) * (up > .5 ? carOcclusion(vW) : 1.); float ro = mix(a.a, .22, .6 + .3 * up); col += specOf(l, n, -V, ro) * .2;
  if (uPass < .5) { float F = .02 + .9 * pow(1. - saturate(dot(-V, n)), 5.); vec3 R = reflect(V, n); col += textureLod(uEnv, R, 1.5 + ro * 5.).rgb * F * .6; }
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- the wet road ----------
export const ROAD_VS = /* glsl */`${VHEAD} attribute vec2 aLane; varying vec2 vL; void main() { vN = vec3(0, 1, 0); vL = aLane; gl_Position = place(modelMatrix * vec4(position, 1.)); }`;
export const ROAD_FS = /* glsl */`${COMMON}
uniform sampler2D uMirror, uMap; uniform vec2 uRes; uniform int uTaps; uniform float uLap, uRain, uDamp, uDrops; varying vec3 vW, vN; varying vec2 vL;
vec2 ripples(vec2 p, float t) { vec2 o = vec2(0); for (int k = 0; k < 2; k++) { p = p * 1.37 + 11.3; vec2 i = floor(p), q = fract(p) - .5; vec3 h = h23(i + float(k) * 31.); float a = fract(t * (.9 + h.z * .5) + h.x), d = length(q - (h.xy - .5) * .5); o += (q / (d + .01)) * sin((d - a * .42) * 58.) * smoothstep(.09, 0., abs(d - a * .42)) * (1. - a); } return o; }
void main() {
  vec3 V = normalize(vW - uCamP); float dist = distance(vW, uCamP), lat = vL.x, s = vL.y; vec2 p = vW.xz;
  vec3 nr; vec4 a = surf(p / 3.1, 0., nr); vec3 a2 = texture(uAlb, vec3(p / 11.7 + .3, 0.)).rgb; vec3 alb = a.rgb * (a2 * 1.6 + .2) * .55; float ro = a.a;
  bool on = abs(lat) < 9.5; float wear = smoothstep(.25, .6, fbm(p * .55)); float fw = fwidth(lat) + .004;
  if (on) { float ed = smoothstep(.10 + fw, .10, abs(abs(lat) - 8.65)), dash = smoothstep(.075 + fw, .075, abs(abs(lat) - 2.95)) * step(fract(s / 9.), .42); float m = max(ed, dash);
    float g = abs(s - 1.5); if (s < 6.) { vec2 c = floor(vec2(lat, s) / .75); m = max(m, step(g, 1.5) * mod(c.x + c.y, 2.)); }
    float back = uLap - s; if (back < 62. && back > 4.) { float r = fract((back - 8.) / 9.), side = step(.5, fract((back - 8.) / 18.)) * 2. - 1.; m = max(m, step(abs(abs(lat - side * 3.) - 1.5), .06) * step(r, .5) + step(abs(lat - side * 3.), 1.5) * step(r, .02)); }
    alb = mix(alb, vec3(.62, .60, .56), m * (.35 + .5 * wear)); ro = mix(ro, .5, m * .5); alb *= 1. - .28 * smoothstep(.9, .0, abs(abs(abs(lat) - 5.8) - .85)); }   // tyre-polished tracks
  // standing water collects in low spots, ruts and against the kerb
  float low = fbm(p * .16 + 4.) * .75 + fbm(p * .6) * .25 + (on ? .16 * smoothstep(6.8, 9.3, abs(lat)) + .05 * smoothstep(.6, 0., abs(abs(abs(lat) - 5.8) - .85)) : .0); float pud = smoothstep(.52, .60, low) * uRain, damp = (.72 + .28 * smoothstep(.3, .55, low)) * uDamp;
  alb *= mix(1., .42, damp); vec3 N = vec3(0, 1, 0), n = normalize(vec3((nr.x * 2. - 1.) * .55, 1., (nr.y * 2. - 1.) * .55)); n = normalize(mix(n, N, max(pud, saturate(dist / 55.) * .8)));
  if (dist < 45. && uPass < .5) { vec2 r = ripples(p * 2.2, uTime * 1.5) * pud * uDrops * (1. - dist / 45.); n = normalize(n + vec3(r.x, 0, r.y) * .16); }
  float rough = mix(mix(ro * .55, .30, damp), .02, pud), occ = carOcclusion(vW), sh = lampShadow(vW);
  vec3 E = texture(uMap, (p - V0.xz) / vec2(${f(BOUNDS.x1 - BOUNDS.x0)}, ${f(BOUNDS.z1 - BOUNDS.z0)})).rgb; Lit l = probe(vec3(p.x, 1.4, p.y));
  vec3 col = alb * (E * mix(1., sh, .85) * (.55 + .45 * max(dot(n, l.d), 0.) / max(.3, l.d.y)) + ambient(n) + carLights(vW, n)) * occ;
  float F = .02 + .98 * pow(1. - saturate(dot(-V, n)), 5.); F = mix(F * .62, F, pud);
  vec3 refl;
  if (uPass > .5) refl = l.c * .10 + uFogC;
  else { vec2 uv = gl_FragCoord.xy / uRes + n.xz * vec2(.055, .10) * (.35 + rough); float spread = rough * .20 * saturate(6. / dist + .22), j = ign(gl_FragCoord.xy); refl = vec3(0); float wsum = 0.;
    for (int i = 0; i < uTaps; i++) { float k = (float(i) + j) / float(uTaps) - .42, w = exp(-k * k * 5.); refl += textureLod(uMirror, uv - vec2((h11(float(i) + j) - .5) * spread * .16, k * spread), rough * 7.5).rgb * w; wsum += w; } refl /= wsum; }
  col = mix(col, refl, F * mix(.55, 1., occ)) + refl * (1. - pud) * damp * .055 * occ; col += specOf(l, n, -V, rough + .12) * .10 * occ * sh;
  gl_FragColor = vec4(fogged(col, vW), 1.);
}`;

// ---------- cars ----------
export const CAR_VS = /* glsl */`${VHEAD} attribute vec2 aMA; varying vec3 vO; flat varying float vM; varying float vAO;
void main() { vec3 p = position * 4.; vO = p; vM = floor(aMA.x * 255. + .5); vAO = aMA.y; vN = normalize(mat3(modelMatrix) * normal); vN.y *= uMir; gl_Position = place(modelMatrix * vec4(p, 1.)); }`;
export const CAR_FS = /* glsl */`${COMMON}
varying vec3 vW, vN, vO; flat varying float vM; varying float vAO; uniform vec3 uPaint, uGlow; uniform float uBrake, uHead, uDetail, uMask, uFlake;
void main() {
  vec3 N = normalize(vN), V = normalize(vW - uCamP); if (dot(N, V) > 0.) N = -N; int m = int(vM + .5); vec3 alb = vec3(.02), emit = vec3(0); float metal = 0., ro = .5, coat = 0.;
  if (m == 0) { alb = uPaint; metal = .72; ro = .36; coat = 1.; } else if (m == 1) { alb = vec3(.014, .015, .018); metal = .25; ro = .34; coat = .6; } else if (m == 3) { alb = vec3(.012); ro = .5; } else if (m == 4) { alb = vec3(.05); metal = .8; ro = .5; }
  else if (m == 5) emit = vec3(.86, .94, 1.) * (.5 + 11. * uHead); else if (m == 6) emit = vec3(1., .018, .012) * (1.9 + 8. * uBrake); else if (m == 7) emit = vec3(1., .3, .03) * .5; else if (m == 8) { alb = vec3(.022); ro = .7; } else if (m == 9) { alb = uPaint * .4 + .01; ro = .6; } else if (m == 10) emit = vec3(.12, .5, .8) * .5;
  else if (m == 11) { alb = vec3(.22, .225, .24); metal = 1.; ro = .3; coat = .5; } else if (m == 12) { alb = vec3(.42); metal = 1.; ro = .26; } else if (m == 13) { alb = vec3(.013); ro = .78; float tr = step(.36, length(vO.yz)); alb *= 1. - .5 * tr * step(.5, fract(atan(vO.y, vO.z) * 11. + abs(vO.x) * 9.)); }
  else if (m == 14) { alb = vec3(.75, .16, .02); ro = .4; coat = .5; } else if (m == 15) { alb = vec3(.35); metal = 1.; ro = .35; } else if (m == 16) emit = uGlow * 3.; else if (m == 17) { alb = vec3(.8); metal = 1.; ro = .05; }
  if (emit.r + emit.g + emit.b > 0.) { gl_FragColor = vec4(fogged(emit, vW), uMask); return; }
  vec3 Nc = N, Nb = N; float near = uDetail * saturate(1.3 - distance(vW, uCamP) / 9.);
  if (m == 0 && uDetail > .5) { vec3 k = h23(floor(vO.xz * 900.) + floor(vO.y * 900.) * 7.) - .5; Nb = normalize(N + k * .16 * uFlake * near); }
  if (near > .01 && (m < 2) && N.y > -.2) { // beads of rain on the lacquer
    vec2 q = (abs(N.y) > .6 ? vO.xz : abs(N.x) > .6 ? vO.zy : vO.xy) * 62.; vec2 i = floor(q), e = fract(q) - .5; vec3 h = h23(i); vec2 c = e - (h.xy - .5) * .5; float r = .12 + .24 * h.z * h.z, d = length(c); if (h.z > .32 && d < r) { vec3 t = normalize(cross(N, vec3(.3, .2, .9))); Nc = normalize(N + (t * c.x + cross(N, t) * c.y) / r * .85 * near); } }
  float ao = vAO * vAO * .75 + vAO * .25, nv = saturate(dot(N, -V)); Lit l = probe(vW + N * .6); l.c *= lampShadow(vW + N * .04) * .85 + .15; vec3 E = diffuseOf(l, N) + carLights(vW, N) * .6;
  vec3 f0 = mix(vec3(.04), alb, metal), Fb = f0 + (max(vec3(1. - ro), f0) - f0) * pow(1. - nv, 5.); vec3 Rb = reflect(V, Nb), Rc = reflect(V, Nc);
  float gloss = uPass > .5 ? 0. : 1.; vec3 envB = gloss > .5 ? textureLod(uEnv, Rb, 1.2 + ro * 6.).rgb : l.c * .25 + .02; vec3 col = alb * (1. - metal) * E * ao + envB * Fb * ao * 1.5 + specOf(l, Nb, -V, ro) * f0 * ao * 1.8 + alb * metal * E * .22 * ao;
  if (coat > 0. && gloss > .5) { float Fc = (.045 + .955 * pow(1. - saturate(dot(Nc, -V)), 5.)) * coat; float hz = saturate(1. + Rc.y * 1.6); col = col * (1. - Fc) + textureLod(uEnv, Rc, .4).rgb * Fc * mix(ao, 1., .35) * mix(.55, 1., hz) * 1.25 + specOf(l, Nc, -V, .08) * .05 * coat * ao; }
  gl_FragColor = vec4(fogged(col, vW), uMask);
}`;
export const GLASS_FS = /* glsl */`${COMMON}
varying vec3 vW, vN, vO; flat varying float vM; varying float vAO; uniform float uDetail;
void main() { vec3 N = normalize(vN), V = normalize(vW - uCamP); if (dot(N, V) > 0.) N = -N; vec3 Nc = N; float near = uDetail * saturate(1.3 - distance(vW, uCamP) / 9.);
  if (near > .01) { vec2 q = vO.xz * 55., i = floor(q), e = fract(q) - .5; vec3 h = h23(i); vec2 c = e - (h.xy - .5) * .5; float r = .1 + .26 * h.z * h.z, d = length(c); if (h.z > .3 && d < r) Nc = normalize(N + vec3(c.x, 0, c.y) / r * near); }
  float F = .05 + .95 * pow(1. - saturate(dot(Nc, -V)), 5.); vec3 env = uPass > .5 ? vec3(.02) : textureLod(uEnv, reflect(V, Nc), .3).rgb; Lit l = probe(vW + N * .6); vec3 c = env * F * 1.3 + specOf(l, Nc, -V, .08) * .05 + vec3(.003, .004, .006); float a = saturate(.62 + F); gl_FragColor = vec4(fogged(c, vW) / a, a); }`;

// ---------- sky, rain, spray ----------
export const SKY_VS = /* glsl */`uniform float uMir; varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * vec3(1, uMir, 1), 1.); gl_Position = p.xyww; }`;
export const SKY_FS = /* glsl */`${COMMON} varying vec3 vD; uniform vec3 uSky, uHorizon, uGlow;
void main() { vec3 d = normalize(vD); float h = max(d.y, 0.); vec2 q = d.xz / (h + .16); float c = fbm(q * 1.5 + uTime * .006) * .65 + fbm(q * 4.2 - uTime * .01) * .35, g = exp(-h * 5.);
  float az = atan(d.x, d.z); vec3 glow = mix(vec3(.20, .085, .055), vec3(.05, .075, .16), .5 + .5 * sin(az * 2. + .7)); glow = mix(glow, vec3(.17, .035, .10), .35 + .35 * sin(az * 3. - 1.)); vec3 col = vec3(.008, .010, .018) + uSky * (1. - .5 * h) + uHorizon * g * (.6 + .4 * c) + glow * uGlow * (g * .75 + smoothstep(.35, .8, c) * .16 * exp(-h * 1.6)); gl_FragColor = vec4(col, 1.); }`;
export const RAIN_VS = /* glsl */`${COMMON} attribute vec3 aSeed; uniform vec3 uVel; uniform float uAmt; varying vec4 vC; varying float vX;
void main() { vec3 box = vec3(34., 18., 34.), fall = vec3(1.2, -13., .6); vec3 p = aSeed * box + fall * uTime; vec3 o = uCamP - box * .5; p = mod(p - o, box) + o; vec3 dir = fall - uVel; float len = .019; vec3 q = p + dir * len * (position.y); vec3 v = normalize(p - uCamP), side = normalize(cross(dir, v)); float d = distance(p, uCamP); q += side * position.x * max(.0018, d * .0010);
  Lit l = probe(p); vec3 c = l.c * 1.05 + .035 + carLights(p, -v) * .5; vX = position.x; vC = vec4(c, uAmt * smoothstep(.6, 2.5, d) * smoothstep(17., 9., d) * .15 * step(.05, p.y)); gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.); }`;
export const RAIN_FS = `precision highp float; varying vec4 vC; varying float vX; void main() { gl_FragColor = vec4(vC.rgb * vC.a * (1. - vX * vX), .85); }`;
export const PUFF_VS = /* glsl */`${COMMON} attribute vec4 aP, aQ; uniform vec3 uRight, uUp; varying vec2 vU; varying vec4 vC;
void main() { vU = position.xy; vec3 p = aP.xyz + (uRight * position.x + uUp * position.y) * aP.w; Lit l = probe(aP.xyz); vec3 c = aQ.y > .5 ? vec3(9., 4.2, 1.2) : min(l.c * .5 + .03 + carLights(aP.xyz, vec3(0, 1, 0)) * .25, vec3(.42, .4, .4)); vC = vec4(c, aQ.x); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
export const PUFF_FS = `precision highp float; varying vec2 vU; varying vec4 vC; void main() { float d = max(0., 1. - dot(vU, vU)); float w = sin(vU.x * 4.1 + vC.a * 31.) * sin(vU.y * 4.7 + vC.a * 23.) * .5 + sin(vU.x * 9.3 - vU.y * 7.1 + vC.a * 40.) * .25; float a = d * d * vC.a * (vC.r > 5. ? 1. : clamp(.75 + w, 0., 1.4)); gl_FragColor = vec4(vC.rgb * a, a * step(vC.r, 5.) * .6); }`;

// ---------- screen passes ----------
export const FS_VS = `varying vec2 vU; void main() { vU = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
export const VOLUME_FS = /* glsl */`${COMMON} varying vec2 vU; uniform sampler2D uDepth; uniform mat4 uInvVP; uniform float uSteps, uFrame;
void main() { float z = texture(uDepth, vU).r; vec4 w = uInvVP * vec4(vU * 2. - 1., z * 2. - 1., 1.); vec3 e = w.xyz / w.w, r = e - uCamP; float D = length(r); r /= D; float M = min(D, 170.), j = fract(ign(gl_FragCoord.xy) + uFrame * .618034); vec3 S = vec3(0); float T = 1., prev = 0.;
  for (float i = 0.; i < uSteps; i++) { float a = (i + j) / uSteps, t = M * a * (.35 + .65 * a), dt = t - prev; prev = t; vec3 p = uCamP + r * t; if (p.y < -.2) break; float rho = (.0022 + .0062 * exp(-max(p.y, 0.) * .16) * (.55 + .9 * vn(p.xz * .07 + vec2(uTime * .25, p.y * .1)))) * uFogD;
    Lit l = probe(p); vec3 c = l.c * .19 + uFogC; vec4 A = uCarA[0]; vec2 fw = vec2(sin(A.z), cos(A.z)); vec3 L = p - vec3(A.x + fw.x * 2.1, .62, A.y + fw.y * 2.1); float d2 = dot(L, L); float ca = dot(normalize(L), vec3(fw.x, -.02, fw.y)); c += vec3(1., .95, .86) * A.w * smoothstep(.9, .995, ca) * 34. / (d2 + 18.);
    float q = exp(-rho * dt); S += T * (1. - q) * c; T *= q; }
  if (D > M) { float q = exp(-(D - M) * .0024 * uFogD * exp(-max(uCamP.y + r.y * min(D, 700.), 0.) * .006)); S += T * (1. - q) * (uFogC * 1.5 + vec3(.03, .016, .010) * exp(-max(r.y, 0.) * 9.)); T *= q; }
  gl_FragColor = vec4(S, T); }`;
export const MERGE_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex, uFog, uDepth; uniform mat4 uReproj; uniform vec2 uFogPx; uniform float uBlur, uNear, uFar;
float lin(float z) { return uNear * uFar / (uFar - z * (uFar - uNear)); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() { float z = texture2D(uDepth, vU).r, lz = lin(z); vec4 c = texture2D(uTex, vU);
  if (uBlur > 0.) { vec4 q = uReproj * vec4(vU * 2. - 1., z * 2. - 1., 1.); vec2 v = (vU - (q.xy / q.w * .5 + .5)) * uBlur; float l = length(v); v *= min(1., .035 / max(l, 1e-5)); if (l > .0012 && c.a > .5) { float j = ign(gl_FragCoord.xy); vec4 s = vec4(c.rgb, 1.); for (int i = 0; i < 9; i++) { vec4 t = texture2D(uTex, vU + v * ((float(i) + j) / 9. - .5)); s += vec4(t.rgb, 1.) * step(.5, t.a); } c.rgb = s.rgb / s.a; } }
  vec4 f = vec4(0); float w = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec2 u = vU + vec2(x, y) * uFogPx; float k = 1. / (.02 + abs(lin(texture2D(uDepth, u).r) - lz) / lz); f += texture2D(uFog, u) * k; w += k; } f /= w;
  gl_FragColor = vec4(min(c.rgb * f.a + f.rgb, vec3(60.)), 1.); }`;
export const DOWN_FS = `precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; uniform float uFirst;
vec3 s(float x, float y) { vec3 c = texture2D(uTex, vU + vec2(x, y) * uPx).rgb; return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c; }
void main() { vec3 c = s(0., 0.) * .125 + (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * .125 + (s(-2., 0.) + s(2., 0.) + s(0., -2.) + s(0., 2.)) * .0625 + (s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * .03125;
  if (uFirst > .5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.25, 1.3, l); } gl_FragColor = vec4(c, 1.); }`;
export const UP_FS = `precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; uniform float uGain;
vec3 s(float x, float y) { return texture2D(uTex, vU + vec2(x, y) * uPx).rgb; } void main() { gl_FragColor = vec4((s(0., 0.) * 4. + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) / 16. * uGain, 1.); }`;
export const FINAL_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex, uBloom; uniform float uTime, uSpeed, uExposure, uWet, uFade; uniform vec2 uRes;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// Khronos PBR Neutral: keeps neon hues where ACES turns red to orange (see docs/research/lighting.md)
vec3 neutral(vec3 c) { float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); if (p < .76) return c; float d = .24, n = 1. - d * d / (p + d - .76); c *= n / p; float g = 1. - 1. / (.07 * (p - n) + 1.); return mix(c, vec3(n), g); }
void main() { vec2 u = vU, d = u - .5; float r2 = dot(d, d);
  if (uWet > 0.) { vec2 g = u * vec2(uRes.x / uRes.y, 1.) * 9.; g.y += uTime * .12; vec2 i = floor(g), e = fract(g) - .5; float h = h21(i), k = h21(i + 7.); vec2 c = e - (vec2(h, k) - .5) * .6; float l = length(c * vec2(1.25, 1.)), rad = .05 + .07 * k, on = step(.86, h21(i + 3.)) * smoothstep(.10, .24, r2); if (l < rad) u -= c / rad * .03 * on * uWet; }
  vec2 ca = d * r2 * (.006 + .012 * uSpeed); vec3 c = vec3(texture2D(uTex, u + ca).r, texture2D(uTex, u).g, texture2D(uTex, u - ca).b);
  c = c * .94 + texture2D(uBloom, u).rgb * .085; c *= uExposure * (1. - r2 * .75);
  c = neutral(c); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .38); c += (h21(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .022; gl_FragColor = vec4(c * uFade, 1.); }`;

export const FXAA_FS = /* glsl */`precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; float L(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
void main() { vec3 m = texture2D(uTex, vU).rgb; float a = L(texture2D(uTex, vU + vec2(-1, -1) * uPx).rgb), b = L(texture2D(uTex, vU + vec2(1, -1) * uPx).rgb), c = L(texture2D(uTex, vU + vec2(-1, 1) * uPx).rgb), e = L(texture2D(uTex, vU + vec2(1, 1) * uPx).rgb), l = L(m), lo = min(l, min(min(a, b), min(c, e))), hi = max(l, max(max(a, b), max(c, e)));
  if (hi - lo < max(.03, hi * .11)) { gl_FragColor = vec4(m, 1.); return; } vec2 d = vec2(-((a + b) - (c + e)), (a + c) - (b + e)); d = clamp(d / (min(abs(d.x), abs(d.y)) + max((a + b + c + e) * .03125, .0078)), -8., 8.) * uPx;
  vec3 A = .5 * (texture2D(uTex, vU + d * (1. / 3. - .5)).rgb + texture2D(uTex, vU + d * (2. / 3. - .5)).rgb), B = A * .5 + .25 * (texture2D(uTex, vU - d * .5).rgb + texture2D(uTex, vU + d * .5).rgb); float k = L(B); gl_FragColor = vec4(k < lo || k > hi ? A : B, 1.); }`;
