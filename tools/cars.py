"""Turn the Khronos CarConcept glTF (CC-BY 4.0) into game-ready cars.
Run once per body: npm run cars -- car.gltf <kestrel|vanta|mako> <out_dir> <preview.png>

Writes <out_dir>/<body>.bin (positions/normals/material+AO/indices per LOD) and <body>.json (layout).
Game space: +Z forward, +Y up, metres, origin on the ground.
"""
import bpy, bmesh, sys, json, math, numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

SRC, BODY, OUT, PNG = sys.argv[sys.argv.index('--') + 1:]
PAINT, PANEL, GLASS, TRIM, MECH, HEAD, TAIL, SIGNAL, CABIN, SEAT, DASH, RIM, RIM2, TYRE, BRAKE, DISC, NEON, MIRROR = range(18)
BY_NAME = {'Paint 1': PAINT, 'Paint 2': PANEL, 'Glass': GLASS, 'Mechanical': MECH, 'Headlight': HEAD, 'Brakelight': TAIL,
           'Signallight': SIGNAL, 'Interior 1': CABIN, 'Interior 2': CABIN, 'Interior 3': SEAT, 'Dashboard': DASH, 'Floormat': CABIN,
           'Rim1': RIM, 'Rim2': RIM2, 'Tireside': TYRE, 'Tiretread': TYRE, 'Brake': BRAKE, 'Disc': DISC, 'Mirror': MIRROR, 'Hardware': RIM}
# The CC-BY licence excludes the Khronos marks, so every part carrying them is dropped.
DROP = ('License', 'Emblem', 'Floormats', 'Wipers', 'Pedal', 'HoodInterior', 'Engine')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene

def slot_of(m):
    return next((v for k, v in BY_NAME.items() if m and m.name.startswith(k)), TRIM)

mats = [bpy.data.materials.new(f'slot{i}') for i in range(18)]
def use_slots(ob):
    ids = [slot_of(m) for m in ob.data.materials] or [TRIM]
    idx = np.empty(len(ob.data.polygons), np.int32); ob.data.polygons.foreach_get('material_index', idx)
    idx = np.array(ids)[np.minimum(idx, len(ids) - 1)].astype(np.int32)
    ob.data.materials.clear()
    for m in mats: ob.data.materials.append(m)
    ob.data.polygons.foreach_set('material_index', idx)

body, wheel, brakes = [], [], []
for ob in list(scene.objects):
    chain = ob.name + ' ' + (ob.parent.name if ob.parent else '')
    if ob.type != 'MESH' or any(d in ob.name for d in DROP): continue
    ob.data = ob.data.copy()
    if 'Wheel' in chain and 'InteriorSteering' not in chain:
        if 'WheelRearL' not in chain: continue      # the rear left wheel points straight; the game places all four from it
        (brakes if 'Brake' in ob.name else wheel).append(ob)
    else: body.append(ob)
for ob, M in [(o, o.matrix_world.copy()) for o in body + wheel + brakes]:
    ob.parent = None; ob.data.transform(M); ob.matrix_world.identity()
    use_slots(ob)
for ob in list(scene.objects):
    if ob not in body + wheel + brakes: bpy.data.objects.remove(ob)

def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    obs[0].name = name
    return obs[0]
car, wheel, brakes = join(body, 'body'), join(wheel, 'wheel'), join(brakes, 'brakes')

HUB = Vector((.98, 1.31, .385))
wheel.data.transform(Matrix.Translation(-HUB)); brakes.data.transform(Matrix.Translation(-HUB))
axle_f, axle_r, track = -1.485, 1.31, .98

# ---------- reshape: every body is the same high quality surface pushed into a different silhouette ----------
def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def deform(fn):
    n = len(car.data.vertices); v = np.empty(n * 3, np.float32); car.data.vertices.foreach_get('co', v)
    v = np.stack(fn(*v.reshape(-1, 3).astype(float).T), 1)
    car.data.vertices.foreach_set('co', v.astype(np.float32).ravel()); car.data.update()
def fender(x, y, z, at, push, spread=.62):
    # swells the arches outward and leaves the cabin alone
    return np.sign(x) * push * np.exp(-((y - at) / spread) ** 2) * ss(.55, 1.0, np.abs(x)) * (1 - ss(.8, 1.0, z))

wheel_scale = 1.0
if BODY == 'vanta':       # wide, low track weapon with a full aero kit
    def f(x, y, z):
        x = x + fender(x, y, z, axle_f, .075) + fender(x, y, z, axle_r, .12, .75)
        return x, y - .10 * ss(-1.9, -2.42, y) + .06 * ss(1.4, 1.94, y), z - .05 * ss(.5, 1.15, z)
    deform(f); track = 1.045; wheel_scale = 1.03
elif BODY == 'mako':      # long-roof shooting brake: tall tail, stretched wheelbase
    def f(x, y, z):
        up = ss(.72, 1.08, z)
        z = z + up * (.05 + .13 * ss(-.2, .9, y) + .13 * ss(.7, 1.55, y)) * ss(-1.75, -.4, y)
        x = x * (1 - .015 * up) + fender(x, y, z, axle_r + .17, .05)
        return x, y + .17 * ss(-.55, .55, y), z + .025
    deform(f); axle_r += .17; track = 1.0; wheel_scale = 1.05
elif BODY == 'ronin':     # drift coupe: fat arches, chopped roof, kicked-up tail
    def f(x, y, z):
        x = x + fender(x, y, z, axle_f, .11, .46) + fender(x, y, z, axle_r, .15, .52)
        z = z - .06 * ss(.75, 1.15, z) + .10 * ss(1.30, 1.88, y) * ss(.62, .84, z)
        return x, y + .10 * ss(-1.9, -2.42, y) - .05 * ss(1.4, 1.94, y), z - .015
    deform(f); track = 1.07; wheel_scale = 1.04
elif BODY == 'comet':     # long-tail hypercar: low, drawn out behind the rear axle
    def f(x, y, z):
        tail = ss(1.30, 1.94, y)
        x = (x + fender(x, y, z, axle_r, .06, .8)) * (1 - .10 * tail)
        return x, y + .46 * tail - .16 * ss(-1.85, -2.42, y), z - .075 * ss(.55, 1.15, z) - .03 * tail * ss(.4, .8, z)
    deform(f); track = 1.01; wheel_scale = 1.02
elif BODY == 'dune':      # lifted rally car: tall, stubby nose, big tyres
    def f(x, y, z):
        x = x + fender(x, y, z, axle_f, .09, .5) + fender(x, y, z, axle_r, .10, .5)
        return x, y + .20 * ss(-1.85, -2.42, y) - .06 * ss(1.5, 1.94, y), z + .15 + .07 * ss(.75, 1.1, z) + .05 * ss(.1, 1.3, y) * ss(.8, 1.1, z)
    deform(f); track = 1.06; wheel_scale = 1.17

# ---------- add-on parts ----------
def add(name, build, mat, bevel=.004):
    bm = bmesh.new(); build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > .6], offset=bevel, segments=2, profile=.6, affect='EDGES')
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    for p in me.polygons: p.material_index = mat; p.use_smooth = True
    me.set_sharp_from_angle(angle=.6)
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob); return ob
def loft(bm, rings):
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    for a, b in zip(vs, vs[1:]):
        for i in range(len(a)): bm.faces.new((a[i], a[(i + 1) % len(a)], b[(i + 1) % len(b)], b[i]))
    bm.faces.new(vs[0][::-1]); bm.faces.new(vs[-1])
def box(cx, cy, cz, sx, sy, sz, rx=0):
    def b(bm):
        c, s = math.cos(rx), math.sin(rx)
        ring = lambda x: [(x, cy + y * c - z * s, cz + y * s + z * c) for y, z in ((-sy/2, -sz/2), (sy/2, -sz/2), (sy/2, sz/2), (-sy/2, sz/2))]
        loft(bm, [ring(cx - sx / 2), ring(cx + sx / 2)])
    return b

bvh = BVHTree.FromPolygons([v.co.copy() for v in car.data.vertices], [tuple(p.vertices) for p in car.data.polygons])
def strip(name, xs, z_of, side, mat, tall=.016, out=.006):
    """A light bar laid on the bodywork: rays find the surface, so it follows every curve."""
    pts = []
    for x in xs:
        z = z_of(x)
        hit = bvh.ray_cast(Vector((x, 4 * side, z)), Vector((0, -side, 0)))[0]
        if hit: pts.append((x, hit.y, z))
    return add(name, lambda bm: loft(bm, [[(x, y - side * .02, z - tall/2), (x, y + side * out, z - tall/2), (x, y + side * out, z + tall/2), (x, y - side * .02, z + tall/2)] for x, y, z in pts]), mat, 0)

lin = lambda a, b, n: [a + (b - a) * i / (n - 1) for i in range(n)]
tail_z = {'kestrel': .80, 'vanta': .78, 'mako': .86, 'ronin': .80, 'comet': .74, 'dune': .95}[BODY]
parts = [strip('rearbar', lin(-.86, .86, 60), lambda x: tail_z - .05 * (x / .86) ** 2, 1, TAIL, .022)]
if BODY == 'vanta':
    parts.append(strip('nosebar', lin(-.55, .55, 40), lambda x: .50 + .03 * abs(x), -1, HEAD, .010))
    foil = [(0, 0), (.04, .016), (.14, .022), (.27, .012), (.33, .004), (.27, -.012), (.14, -.022), (.04, -.016)]
    parts.append(add('wing', lambda bm: loft(bm, [[(x, 1.66 + p * .98 + .03 * abs(x), 1.20 + .035 * abs(x) ** 2 + q + p * .16) for p, q in foil] for x in lin(-.95, .95, 25)]), PANEL, 0))
    for s in (-1, 1):
        parts += [add('endplate', box(s * .965, 1.82, 1.20, .014, .40, .20), PANEL), add('strut', box(s * .46, 1.72, 1.06, .018, .16, .32, -.18), TRIM),
                  add('canard', box(s * 1.02, -2.12, .40, .14, .24, .010, .22), PANEL), add('canard2', box(s * 1.04, -2.06, .28, .16, .26, .010, .2), PANEL),
                  add('skirt', box(s * 1.10, -.08, .125, .14, 1.95, .022), PANEL), add('skirtglow', box(s * 1.172, -.08, .128, .006, 1.80, .008), NEON, 0)]
    parts.append(add('splitter', lambda bm: loft(bm, [[(x, -2.60 + .20 * abs(x) ** 2.4, .115), (x, -2.05, .115), (x, -2.05, .137), (x, -2.60 + .20 * abs(x) ** 2.4, .130)] for x in lin(-1.06, 1.06, 25)]), PANEL))
    for x in (-.56, -.28, 0, .28, .56): parts.append(add('fin', box(x, 1.90, .20, .014, .44, .17, .12), PANEL))
    parts.append(add('scoop', lambda bm: loft(bm, [[(-w, y, z0), (w, y, z0), (w * .8, y, z0 + h), (-w * .8, y, z0 + h)] for y, w, z0, h in ((-.12, .19, 1.05, .085), (.25, .19, 1.04, .09), (.75, .12, 1.02, .05), (1.1, .05, .99, .01))]), PANEL, .012))
if BODY == 'mako':
    parts.append(strip('nosebar', lin(-.95, .95, 70), lambda x: .665 - .02 * abs(x), -1, HEAD, .012))
    for s in (-1, 1): parts.append(add('skirtglow', box(s * 1.105, .02, .165, .006, 1.7, .010), NEON, 0))
if BODY == 'ronin':
    parts.append(strip('nosebar', lin(-.80, .80, 60), lambda x: .60 - .03 * abs(x), -1, HEAD, .010))
    parts.append(add('splitter', lambda bm: loft(bm, [[(x, -2.40 + .22 * abs(x) ** 2.4, .125), (x, -1.95, .125), (x, -1.95, .150), (x, -2.40 + .22 * abs(x) ** 2.4, .142)] for x in lin(-1.05, 1.05, 25)]), PANEL))
    parts.append(add('ducktail', lambda bm: loft(bm, [[(x, 1.60 - .10 * abs(x) ** 2, .985 - .10 * abs(x) ** 2.5), (x, 1.88 - .16 * abs(x) ** 2, 1.055 - .12 * abs(x) ** 2.5), (x, 1.89 - .16 * abs(x) ** 2, 1.035 - .12 * abs(x) ** 2.5), (x, 1.62 - .10 * abs(x) ** 2, .93 - .12 * abs(x) ** 2.5)] for x in lin(-.84, .84, 31)]), PANEL, 0))
    for s in (-1, 1): parts += [add('skirt', box(s * 1.12, -.08, .13, .12, 1.8, .024), PANEL), add('skirtglow', box(s * 1.183, -.08, .132, .006, 1.66, .008), NEON, 0)]
    for x in (-.60, -.36, -.12, .12, .36, .60): parts.append(add('fin', box(x, 1.84, .21, .014, .40, .19, .16), PANEL))
if BODY == 'comet':
    parts.append(strip('nosebar', lin(-.90, .90, 60), lambda x: .52 + .02 * abs(x), -1, HEAD, .009))
    parts.append(add('sharkfin', lambda bm: loft(bm, [[(-t, y, a), (t, y, a), (t * .4, y + .04, b), (-t * .4, y + .04, b)] for y, t, a, b in ((.30, .010, .98, 1.02), (.80, .016, .92, 1.10), (1.40, .016, .82, 1.13), (2.05, .012, .72, 1.12), (2.28, .008, .72, 1.08))]), PANEL, 0))
    foil = [(0, 0), (.03, .012), (.12, .018), (.24, .010), (.30, .002), (.24, -.010), (.12, -.018), (.03, -.012)]
    parts.append(add('wing', lambda bm: loft(bm, [[(x, 2.00 + p, 1.02 + q + p * .14) for p, q in foil] for x in lin(-.92, .92, 25)]), PANEL, 0))
    for s in (-1, 1): parts += [add('endplate', box(s * .93, 2.14, .92, .014, .38, .30), PANEL), add('skirt', box(s * 1.06, -.05, .125, .10, 1.95, .020), PANEL), add('skirtglow', box(s * 1.112, -.05, .127, .006, 1.80, .008), NEON, 0)]
    for x in (-.54, -.27, 0, .27, .54): parts.append(add('fin', box(x, 2.24, .19, .012, .46, .15, .10), PANEL))
if BODY == 'dune':
    parts.append(strip('nosebar', lin(-.80, .80, 60), lambda x: .76 - .02 * abs(x), -1, HEAD, .014))
    for x in (-.50, .50): parts.append(add('rail', box(x, .22, 1.425, .03, 1.15, .03), TRIM, .006))
    for y in (-.28, .10, .48, .78): parts.append(add('bar', box(0, y, 1.45, 1.10, .035, .022), TRIM, .005))
    parts.append(add('lampbar', box(0, -.38, 1.475, 1.02, .07, .085), TRIM, .008))
    for i in range(6): parts.append(add('lamp', box(-.42 + i * .168, -.418, 1.475, .135, .010, .058), HEAD, 0))
    parts.append(add('skid', lambda bm: loft(bm, [[(x, -2.24 + .20 * abs(x) ** 2.4, .40), (x, -1.80, .22), (x, -1.78, .245), (x, -2.22 + .20 * abs(x) ** 2.4, .43)] for x in lin(-.70, .70, 15)]), RIM, .004))
    for s in (-1, 1): parts += [add('step', box(s * 1.05, -.08, .27, .16, 1.55, .035), TRIM, .008), add('skirtglow', box(s * 1.132, -.08, .275, .006, 1.4, .010), NEON, 0), add('flap', box(s * 1.08, 1.82, .36, .22, .012, .26), TRIM)]
car = join([car] + parts, 'body')

# ---------- ambient occlusion baked into the vertices ----------
def bake(ob, floor_z):
    me = ob.data
    me.color_attributes.active_color = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, floor_z)); fl = bpy.context.object
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); bpy.data.objects.remove(fl)
scene.render.engine = 'CYCLES'; scene.cycles.samples = 40; scene.cycles.use_denoising = False
scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = .9
bake(car, 0); bake(wheel, -.6); bake(brakes, -.6)

# ---------- LODs and export ----------
def lod(ob, tris):
    ob.data.calc_loop_triangles(); have = len(ob.data.loop_triangles)
    if tris >= have: return ob
    c = ob.copy(); c.data = ob.data.copy(); scene.collection.objects.link(c)
    if 'custom_normal' in c.data.attributes: c.data.attributes.remove(c.data.attributes['custom_normal'])
    bm = bmesh.new(); bm.from_mesh(c.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0004); bm.to_mesh(c.data); bm.free()
    m = c.modifiers.new('d', 'DECIMATE'); m.ratio = tris / have; m.use_collapse_triangulate = True
    bpy.ops.object.select_all(action='DESELECT'); c.select_set(True); bpy.context.view_layer.objects.active = c
    bpy.ops.object.modifier_apply(modifier='d')
    for p in c.data.polygons: p.use_smooth = True
    c.data.set_sharp_from_angle(angle=.65); return c

blob, meta = bytearray(), {'body': BODY, 'axleF': -axle_f, 'axleR': -axle_r, 'track': track, 'wheelR': .385 * wheel_scale, 'wheelScale': wheel_scale, 'lods': []}
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
def export(ob, keep):
    me = ob.data; me.calc_loop_triangles(); nt = len(me.loop_triangles)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
    tv = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('vertices', tv)
    tm = np.empty(nt, np.int32); me.loop_triangles.foreach_get('material_index', tm)
    sel = np.repeat(keep(tm), 3); tl, tv, tm = tl[sel], tv[sel], np.repeat(tm, 3)[sel]
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)[tv]
    no = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', no); no = no.reshape(-1, 3)[tl]
    ao = np.empty(len(me.vertices) * 4, np.float32); me.color_attributes['ao'].data.foreach_get('color', ao); ao = ao.reshape(-1, 4)[tv, 0]
    g = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)      # Blender -> game axes
    rec = np.zeros(len(tv), dtype=[('p', '<i2', 3), ('a', 'u1', 2), ('n', 'i1', 3), ('_', 'u1')])
    rec['p'] = np.round(g(co) / 4 * 32767)                        # 0.12 mm steps
    rec['n'] = np.round(np.clip(g(no), -1, 1) * 127)
    rec['a'] = np.stack([tm, np.round(np.clip(ao, 0, 1) * 255)], 1)
    u, first, inv = np.unique(rec, return_index=True, return_inverse=True)
    rank = np.empty(len(u), np.int64); rank[np.argsort(first)] = np.arange(len(u))      # number by first use, for the vertex cache
    idx = rank[inv.reshape(-1)]; big = len(u) > 65535
    return {'v': len(u), 'i': len(idx), 'vo': put(u[np.argsort(first)]), 'io': put(idx.astype(np.uint32 if big else np.uint16)), 'u32': big}
for tb, tw in ((10**9, 10**9), (30000, 3200), (7000, 700)):
    b, w, k = lod(car, tb), lod(wheel, tw), lod(brakes, max(200, tw // 8))
    meta['lods'].append({'body': export(b, lambda m: m != GLASS), 'glass': export(b, lambda m: m == GLASS), 'wheel': export(w, lambda m: m >= 0), 'brake': export(k, lambda m: m >= 0)})
    print('LOD', BODY, {k2: v['i'] // 3 for k2, v in meta['lods'][-1].items()})
open(f'{OUT}/{BODY}.bin', 'wb').write(blob); json.dump(meta, open(f'{OUT}/{BODY}.json', 'w'))
print('WROTE', BODY, len(blob))

# ---------- preview render ----------
look = {PAINT: ((.55, .02, .06), .6, .28), PANEL: ((.012, .012, .015), .3, .35), GLASS: ((.01, .012, .015), 0, .04), TRIM: ((.01, .01, .01), 0, .5), CABIN: ((.02, .02, .025), 0, .7), SEAT: ((.3, .02, .04), 0, .6),
        MECH: ((.05, .05, .05), .8, .5), RIM: ((.06, .06, .07), 1, .3), RIM2: ((.4, .4, .42), 1, .25), TYRE: ((.012, .012, .012), 0, .8), BRAKE: ((.6, .1, .02), .2, .4), DISC: ((.4, .4, .4), 1, .35), MIRROR: ((.8, .8, .8), 1, .05)}
glow = {HEAD: ((.8, .9, 1), 14), TAIL: ((1, .02, .03), 10), SIGNAL: ((1, .4, .05), 3), DASH: ((.1, .7, 1), 2), NEON: ((0, .8, 1), 12)}
for i, m in enumerate(mats):
    m.use_nodes = True; b = m.node_tree.nodes.get('Principled BSDF')
    if i in glow: b.inputs['Emission Color'].default_value = (*glow[i][0], 1); b.inputs['Emission Strength'].default_value = glow[i][1]
    else:
        c, me, r = look[i]; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = me; b.inputs['Roughness'].default_value = r
        if i == PAINT: b.inputs['Coat Weight'].default_value = 1
        if i == GLASS: b.inputs['Alpha'].default_value = .55
for ob in list(scene.objects):
    if ob not in (car, wheel, brakes): bpy.data.objects.remove(ob)
for sx in (-1, 1):
    for ay in (axle_f, axle_r):
        for src in (wheel, brakes):
            o = src.copy(); scene.collection.objects.link(o); o.location = (sx * track, ay, .385 * wheel_scale); o.scale = (wheel_scale,) * 3
            if sx < 0: o.rotation_mode = 'XYZ'; o.rotation_euler = (0, 0, math.pi)
wheel.hide_render = brakes.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=60); pl = bpy.context.object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gb = gm.node_tree.nodes['Principled BSDF']; gb.inputs['Base Color'].default_value = (.02, .02, .025, 1); gb.inputs['Roughness'].default_value = .18; pl.data.materials.append(gm)
def aim(o, loc): o.location = loc; o.rotation_euler = (Vector((0, 0, .5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
def area(loc, size, col, e):
    d = bpy.data.lights.new('a', 'AREA'); d.shape = 'RECTANGLE'; d.size, d.size_y = size; d.color = col; d.energy = e
    o = bpy.data.objects.new('a', d); scene.collection.objects.link(o); aim(o, loc)
area((0, 0, 5), (6, 1.2), (.85, .92, 1), 420); area((-6, -3, 2), (1, 5), (1, .15, .5), 380); area((6, 2, 2.4), (1, 5), (.1, .7, 1), 380); area((0, -7, 2.2), (6, .5), (1, .9, .8), 160)
scene.world.use_nodes = True; scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.01, .012, .02, 1)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.lens = 50
scene.cycles.samples = 36; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = 800, 420
scene.view_settings.view_transform = 'AgX'
for tag, loc in (('front', (-4.6, -5.6, 1.7)), ('rear', (4.4, 5.9, 1.9))):
    aim(cam, loc); scene.render.filepath = PNG.replace('.png', f'_{tag}.png'); bpy.ops.render.render(write_still=True)
