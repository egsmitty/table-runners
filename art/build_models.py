"""Builds the cast of Table Runners in Blender and exports it for the game.
Run: blender --background --factory-startup --python art/build_models.py -- <out.glb> <preview folder>
Then shrink it: npx @gltf-transform/cli quantize <out.glb> <out.glb>
Characters face -Y here, which becomes +Z in the game. Moving parts hang under named empties."""
import bpy, math, sys, os
from mathutils import Vector
out, shots = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
C = bpy.context; pi = math.pi

def mat(name, hexa, rough=.4, metal=0, coat=0, glow=0):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes['Principled BSDF']
    rgb = [int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in rgb] + [1]
    b.inputs['Base Color'].default_value = lin
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if glow:
        b.inputs['Emission Color'].default_value = lin
        b.inputs['Emission Strength'].default_value = glow
    return m
M = dict(
    white=mat('white', '#ffffff', .15, coat=1), ink=mat('ink', '#1d1418', .2, coat=1), glove=mat('glove', '#fff8ec', .6),
    skin=mat('limb', '#33242a', .55), mouth=mat('mouth', '#5b1522', .5), tongue=mat('tongue', '#f0707e', .4),
    blue=mat('blue', '#2f78c9', .12, coat=1), cream=mat('cream', '#fff1d6', .2, coat=1), gold=mat('gold', '#e8b23a', .22, 1),
    green=mat('green', '#46a34a', .5), dark=mat('darkgreen', '#2f7d3a', .55), clay=mat('clay', '#d0703f', .85), soil=mat('soil', '#4a2d20', 1),
    petal=mat('petal', '#ff6fa3', .45), pink=mat('pink', '#ec4f93', .15, coat=1), steel=mat('steel', '#dfe5ea', .16, 1),
    crust=mat('crust', '#a35f28', .9), bread=mat('bread', '#f3cb8a', .95), duck=mat('duck', '#ffd02e', .22, coat=1), duckwing=mat('duckwing', '#ffb91a', .25, coat=1),
    beak=mat('beak', '#ff7a1a', .25, coat=1), lidblue=mat('lidblue', '#1f569b', .5), lidpink=mat('lidpink', '#b92f70', .5), lidduck=mat('lidduck', '#e8980f', .5), navy=mat('navy', '#22335f', .7), fur=mat('fur', '#7f8296', .95), pale=mat('pale', '#efeaf0', .95),
    red=mat('red', '#d9302c', .15, coat=1), lidred=mat('lidred', '#93201f', .5), globe=mat('globe', '#dff3f7', .06, coat=1), carton=mat('carton', '#fbfaf4', .45), sky=mat('sky', '#58b7e8', .4), lidsky=mat('lidsky', '#2f83b3', .5),
    plum=mat('plum', '#7440b0', .1, coat=1), lidplum=mat('lidplum', '#4b2478', .5), teal=mat('teal', '#17a398', .15, coat=1), lidteal=mat('lidteal', '#0d6b65', .5), ginger=mat('ginger', '#b06a30', .85), lidginger=mat('lidginger', '#7a4218', .8), icing=mat('icing', '#fffaf2', .5),
    iron=mat('iron', '#8d9bb8', .3, .3, coat=.6), lidiron=mat('lidiron', '#2d3444', .5), avoskin=mat('avoskin', '#3f6b22', .75), avoflesh=mat('avoflesh', '#d3e36c', .5), lidavo=mat('lidavo', '#7f9c25', .5), pit=mat('pit', '#7a4522', .25, coat=.6),
    pumpkin=mat('pumpkin', '#f0641e', .35, coat=.3), lidpumpkin=mat('lidpumpkin', '#a83c0c', .5),
    nose=mat('nose', '#f08a9c', .4), cateye=mat('cateye', '#c9f043', .1, coat=1, glow=.4))

def link(o, parent, m=None, smooth=True):
    o.parent = parent
    if m: o.data.materials.clear(); o.data.materials.append(M[m])
    if smooth and o.type == 'MESH': o.data.shade_smooth()
    return o
def empty(name, parent=None, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); C.collection.objects.link(o); o.parent = parent; o.location = at; return o
def ball(p, m, at, s, seg=28):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=at)
    o = C.object; o.scale = (s, s, s) if isinstance(s, (int, float)) else s; return link(o, p, m)
def lathe(p, m, pts, seg=48):
    vs = [(r * math.cos(a * 2 * pi / seg), r * math.sin(a * 2 * pi / seg), z) for r, z in pts for a in range(seg)]
    fs = [(i * seg + a, i * seg + (a + 1) % seg, (i + 1) * seg + (a + 1) % seg, (i + 1) * seg + a) for i in range(len(pts) - 1) for a in range(seg)]
    me = bpy.data.meshes.new('lathe'); me.from_pydata(vs, [], fs); me.update()
    o = bpy.data.objects.new('lathe', me); C.collection.objects.link(o)
    C.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-4)
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    link(o, p, m); o.data.set_sharp_from_angle(angle=math.radians(50)); return o
def smooth_profile(pts, n=6):
    res = []
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            res.append(tuple(max(.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3), 0) for j in (0, 1)))
    return res + [pts[-1]]
def tube(p, m, pts, r, radii=None, cyclic=False, res=8):
    cu = bpy.data.curves.new('tube', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 5; cu.resolution_u = res; cu.use_fill_caps = True
    s = cu.splines.new('NURBS'); s.points.add(len(pts) - 1); s.use_endpoint_u = True; s.order_u = 3; s.use_cyclic_u = cyclic
    for i, q in enumerate(pts): s.points[i].co = (*q, 1); s.points[i].radius = radii[i] if radii else 1
    o = bpy.data.objects.new('tube', cu); C.collection.objects.link(o)
    for x in C.selected_objects: x.select_set(False)
    o.select_set(True); C.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH'); return link(C.object, p, m)
def ring(p, m, at, R, r, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=48, minor_segments=12, location=at, rotation=rot); return link(C.object, p, m)
def box(p, m, at, size, bevel=.03, seg=4):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = C.object; o.scale = size; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; bpy.ops.object.modifier_apply(modifier='b'); return link(o, p, m)
def blob(p, m, balls, voxel=.012, relax=8, ratio=.35):
    """Melts a list of (position, radius or xyz radii) into one smooth organic shape."""
    for x in C.selected_objects: x.select_set(False)
    obs = []
    for at, s in balls:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=at); C.object.scale = (s, s, s) if isinstance(s, (int, float)) else s; obs.append(C.object)
    for o in obs: o.select_set(True)
    C.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o = C.object
    for kind, kw in (('REMESH', dict(mode='VOXEL', voxel_size=voxel)), ('SMOOTH', dict(iterations=relax, factor=.6)), ('DECIMATE', dict(ratio=ratio))):
        md = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(md, k, v)
        bpy.ops.object.modifier_apply(modifier=md.name)
    return link(o, p, m)
def chain(a, b, ra, rb, n=7):
    a, b = Vector(a), Vector(b); return [(tuple(a.lerp(b, i / (n - 1))), ra + (rb - ra) * i / (n - 1)) for i in range(n)]

def face(body, who, at, gap, size, lid, tilt=0):
    """Eyes with pupils and lids, brows and a mouth, each on its own handle for the game to move."""
    f = empty(f'{who}_face', body, at); f.rotation_euler.x = tilt
    for s, n in ((1, 'L'), (-1, 'R')):
        e = empty(f'{who}_eye{n}', f, (s * gap, 0, 0))
        ball(e, 'white', (0, 0, 0), (size, size * 1.1, size * 1.1))
        pu = empty(f'{who}_pupil{n}', e)
        ball(pu, 'ink', (-s * size * .12, -size * .8, 0), (size * .5, size * .36, size * .6))
        ball(pu, 'white', (-s * size * .12 + size * .18, -size * 1.1, size * .22), (size * .15, size * .05, size * .15), 12)
        l = empty(f'{who}_lid{n}', e)  # turn about X to blink
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14); o = C.object
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.bisect(plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True); bpy.ops.object.mode_set(mode='OBJECT')
        o.scale = (size * 1.14, size * 1.26, size * 1.26); link(o, l, lid); l.rotation_euler.x = .3  # more turns it down over the front
        b = empty(f'{who}_brow{n}', f, (s * gap, -size * .75, size * 1.7)); b.rotation_euler.y = s * .22
        tube(b, 'ink', [(-size * .85, .012, -.012), (0, -.008, .014), (size * .85, .012, -.012)], size * .17, [.55, 1.15, .55])
    w = size * 1.05; z = -size * 1.75
    sm = empty(f'{who}_smile', f, (0, -size * .42, z))
    tube(sm, 'ink', [(-w, .03, .035), (-w * .5, -.004, -.022), (w * .5, -.004, -.022), (w, .03, .035)], .014, [.6, 1.1, 1.1, .6])
    op = empty(f'{who}_open', f, (0, -size * .36, z - .01))
    ball(op, 'mouth', (0, 0, 0), (w * .8, .03, size * .72)); ball(op, 'tongue', (0, -.017, -size * .36), (w * .46, .02, size * .3), 16)
    box(op, 'white', (0, -.02, size * .5), (w * .9, .026, size * .26), .01, 2)
    op.scale = (.001, .001, .001)
def limbs(root, body, who, hip, shoulder, shoe, arms=True):
    for s, n in ((1, 'L'), (-1, 'R')):
        l = empty(f'{who}_leg{n}', root, (s * hip, 0, .27)); k = empty(f'{who}_knee{n}', l, (0, 0, -.115))
        tube(l, 'skin', [(0, 0, .03), (0, 0, -.05), (0, 0, -.115)], .03); tube(k, 'skin', [(0, 0, 0), (0, 0, -.07), (0, 0, -.1)], .028)
        blob(k, shoe, [((0, -.075, -.115), (.074, .085, .055)), ((0, .015, -.105), (.06, .07, .062)), ((0, -.02, -.1), .055)], .009, 5)
        ball(k, 'cream', (0, -.045, -.15), (.079, .125, .016), 20)
        if not arms: continue
        a = empty(f'{who}_arm{n}', body, (s * shoulder[0], shoulder[1], shoulder[2])); a.rotation_euler.y = -s * .5
        tube(a, 'skin', [(0, 0, 0), (0, 0, -.07), (0, 0, -.14)], .027); el = empty(f'{who}_elbow{n}', a, (0, 0, -.14)); el.rotation_euler.x = -.5
        tube(el, 'skin', [(0, 0, 0), (0, 0, -.05), (0, 0, -.11)], .026)
        h = empty(f'{who}_hand{n}', el, (0, 0, -.12))
        ring(h, 'glove', (0, 0, .005), .034, .017)
        blob(h, 'glove', [((0, 0, -.045), (.05, .036, .05))] + [q for x in (-.032, 0, .032) for q in chain((x * .8, 0, -.07), (x * 1.5, -.012, -.125), .021, .019, 5)] + chain((-s * .03, -.01, -.035), (-s * .078, -.03, -.055), .02, .018, 5), .007, 5, .45)

# ---------- Dame Dribble ----------
def teapot():
    w = 'teapot'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    lathe(b, 'blue', smooth_profile([(0, 0), (.17, .005), (.3, .08), (.385, .24), (.35, .4), (.24, .5), (.2, .51)]))
    lathe(b, 'gold', smooth_profile([(.13, .0), (.19, -.005), (.2, .02), (.17, .035)], 4)); ring(b, 'gold', (0, 0, .505), .215, .016)
    lid = empty(w + '_lid', b, (0, 0, .51)); lathe(lid, 'cream', smooth_profile([(.205, 0), (.19, .05), (.11, .1), (.03, .12), (0, .12)]))
    lathe(lid, 'gold', smooth_profile([(.02, .11), (.03, .13), (.062, .165), (.045, .205), (0, .215)]))
    tube(b, 'blue', [(.29, 0, .13), (.43, 0, .13), (.47, 0, .27), (.5, 0, .4), (.61, 0, .46)], .06, [1.45, 1.2, .95, .75, .85]); ring(b, 'gold', (.605, 0, .458), .05, .013, (0, 1.1, 0))
    tube(b, 'cream', [(-.33, 0, .4), (-.47, 0, .47), (-.6, 0, .36), (-.55, 0, .17), (-.35, 0, .12)], .036, [1, 1.1, 1.15, 1, .85])
    for i in range(9):  # painted flowers round the back
        a = pi * (.62 + i * .095) - pi / 2; z = .16 + (i % 2) * .17; R = .37 if z < .2 else .365
        c = Vector((math.cos(a + pi / 2) * R, math.sin(a + pi / 2) * -R * -1, z))
        ball(b, 'gold', c, .02, 10)
        for k in range(5):
            t = Vector((-math.sin(a + pi / 2), math.cos(a + pi / 2), 0)); q = c + t * math.cos(k * 1.257) * .034 + Vector((0, 0, math.sin(k * 1.257) * .034)); ball(b, 'cream', q, .019, 10)
    face(b, w, (0, -.335, .32), .115, .092, 'lidblue', .06); limbs(r, b, w, .13, (.31, -.12, .2), 'gold')
# ---------- Prickly Keith ----------
def cactus():
    w = 'cactus'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    lathe(b, 'clay', smooth_profile([(0, 0), (.19, 0), (.22, .05), (.275, .2)], 4)); lathe(b, 'clay', [(.275, .185), (.315, .19), (.325, .205), (.325, .275), (.31, .29), (.27, .29), (.26, .25), (0, .25)]); lathe(b, 'soil', [(.265, .262), (.12, .275), (0, .28)])
    seg, rows = 96, 26; vs = []
    for j in range(rows + 1):
        t = j / rows; z = .24 + .62 * t; R = .222 * (min(1, .86 + t * .5) if t < .3 else 1) * math.sqrt(max(0, 1 - max(0, (t - .62) / .38) ** 2))
        for i in range(seg):
            a = i * 2 * pi / seg; q = R * (1 + .055 * math.cos(a * 12)); vs.append((q * math.cos(a), q * math.sin(a), z))
    me = bpy.data.meshes.new('trunk'); me.from_pydata(vs, [], [(j * seg + i, j * seg + (i + 1) % seg, (j + 1) * seg + (i + 1) % seg, (j + 1) * seg + i) for j in range(rows) for i in range(seg)])
    o = bpy.data.objects.new('trunk', me); C.collection.objects.link(o); link(o, b, 'green')
    for i in range(12):
        a = (i + .5) * pi / 6 + pi / 12
        if math.sin(a) < -.72: continue
        for j in range(5):
            z = .36 + j * .095; c = Vector((math.cos(a) * .232, math.sin(a) * .232, z))
            for t in (-.5, 0, .5):
                bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=.007, radius2=0, depth=.075, location=c); k = C.object
                k.rotation_mode = 'QUATERNION'; k.rotation_quaternion = Vector((math.cos(a + t), math.sin(a + t), .25)).to_track_quat('Z', 'Y'); link(k, b, 'white')
    for s, n, z in ((1, 'L', .5), (-1, 'R', .56)):  # his arms are branches
        a = empty(f'{w}_arm{n}', b, (s * .19, 0, z)); blob(a, 'green', chain((0, 0, 0), (s * .15, 0, .005), .072, .072) + chain((s * .15, 0, .005), (s * .185, -.01, .06), .072, .07, 4), .013, 8)
        e = empty(f'{w}_elbow{n}', a, (s * .185, -.01, .06)); blob(e, 'green', chain((0, 0, 0), (0, 0, .14), .07, .06), .013, 6); h = empty(f'{w}_hand{n}', e, (0, 0, .2))
        for x in range(5): ball(h, 'petal', (math.cos(x * 1.257) * .035, math.sin(x * 1.257) * .035, -.005), (.03, .03, .018), 12)
        ball(h, 'gold', (0, 0, .008), .02, 12)
    fl = empty(w + '_flower', b, (0, 0, .85)); tube(fl, 'dark', [(0, 0, -.01), (.01, 0, .03), (0, 0, .06)], .018)
    for ringn, (n, R, tilt) in enumerate(((8, .085, .5), (6, .05, 1))):
        for i in range(n):
            a = i * 2 * pi / n + ringn * .4; k = ball(fl, 'petal', (math.cos(a) * R, math.sin(a) * R, .075 + ringn * .022), (.056, .032, .014), 14); k.rotation_euler = (0, -tilt * .8, a)
    ball(fl, 'gold', (0, 0, .1), (.035, .035, .026), 16)
    face(b, w, (0, -.2, .615), .094, .08, 'dark'); limbs(r, b, w, .1, None, 'clay', False)
# ---------- Popsworth ----------
def toaster():
    w = 'toaster'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    box(b, 'pink', (0, 0, .27), (.72, .42, .46), .13, 8); box(b, 'steel', (0, 0, .045), (.78, .48, .07), .03); box(b, 'steel', (0, 0, .5), (.54, .3, .03), .012)
    for s in (1, -1): box(b, 'steel', (s * .352, 0, .27), (.03, .3, .3), .012)
    for y in (-.075, .075): box(b, 'ink', (0, y, .513), (.46, .085, .012), .004, 2)
    lv = empty(w + '_lever', b, (.375, 0, .36)); box(lv, 'ink', (.035, 0, 0), (.08, .1, .045), .018); box(b, 'ink', (.368, 0, .27), (.012, .025, .24), .004, 2)
    dial = lathe(b, 'steel', [(0, .03), (.04, .03), (.048, .02), (.05, 0)], 24); dial.location = (.23, -.215, .13); dial.rotation_euler.x = pi / 2
    for y, n in ((-.075, 'A'), (.075, 'B')):
        t = empty(f'{w}_toast{n}', b, (0, y, .47))
        for m, sc, th in (('crust', 1, .055), ('bread', .84, .062)):
            pts = [(-.19, -.16), (.19, -.16), (.19, .06), (.225, .1), (.215, .165), (.15, .2), (0, .205), (-.15, .2), (-.215, .165), (-.225, .1), (-.19, .06)]
            cu = bpy.data.curves.new('slice', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = th / 2 - .01; cu.bevel_depth = .01; cu.bevel_resolution = 2
            sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = True
            for i, q in enumerate(pts): sp.points[i].co = (q[0] * sc, q[1] * sc, 0, 1)
            o = bpy.data.objects.new('slice', cu); C.collection.objects.link(o)
            for x in C.selected_objects: x.select_set(False)
            o.select_set(True); C.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH'); o = link(C.object, t, m, False); o.rotation_euler.x = pi / 2; o.location.z = .02
    tube(b, 'ink', [(-.2, .22, .08), (-.24, .36, .02), (-.1, .46, -.05), (-.02, .56, .03)], .017); box(b, 'ink', (-.01, .58, .04), (.08, .07, .06), .015)
    face(b, w, (0, -.2, .33), .13, .096, 'lidpink'); limbs(r, b, w, .17, (.37, -.04, .2), 'steel')
# ---------- Admiral Squeak ----------
def duck():
    w = 'duck'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    blob(b, 'duck', [((0, .05, .2), (.33, .37, .2)), ((0, -.1, .23), (.27, .25, .2)), ((0, .3, .29), (.2, .17, .13))] + chain((0, .34, .3), (0, .5, .5), .15, .05, 22), .014, 10, .5)
    blob(b, 'duck', [((0, -.05, .4), (.17, .17, .12)), ((0, -.06, .6), (.27, .255, .25))], .014, 6, .5)
    for s in (1, -1):  # moulded wings
        k = blob(b, 'duckwing', [((s * .32, .06, .25), (.05, .2, .11)), ((s * .345, .2, .3), (.04, .13, .075)), ((s * .35, .3, .345), (.03, .08, .045))], .012, 6, .5)
    hat = empty(w + '_lid', b, (0, -.03, .825)); hat.rotation_euler = (-.1, .1, 0)
    lathe(hat, 'navy', [(0, -.02), (.18, -.02), (.19, 0), (.19, .06), (.18, .07)]); ring(hat, 'gold', (0, 0, .058), .188, .013)
    lathe(hat, 'cream', smooth_profile([(.18, .06), (.235, .105), (.245, .14), (.19, .175), (.08, .185), (0, .186)]))
    k = blob(hat, 'ink', [((0, -.17, -.012), (.15, .1, .014))], .009, 3); k.rotation_euler.x = .12
    ball(hat, 'gold', (0, -.2, .045), (.036, .018, .036), 16); ball(hat, 'gold', (0, -.198, .085), (.016, .012, .022), 12)
    for s in (1, -1): ball(hat, 'gold', (s * .05, -.194, .04), (.03, .012, .013), 12)
    face(b, w, (0, -.27, .645), .102, .086, 'lidduck')
    f = bpy.data.objects[w + '_face']
    blob(f, 'beak', [((0, -.09, -.125), (.15, .13, .034)), ((0, -.03, -.105), (.1, .1, .05))], .009, 5, .5)
    for o in list(bpy.data.objects[w + '_smile'].children): bpy.data.objects.remove(o)  # the beak is mouth enough
    for n in 'LR': q = bpy.data.objects[f'{w}_brow{n}']; q.location.y, q.location.z = -.03, .118
    op = bpy.data.objects[w + '_open']; op.location = (0, -.15, -.185)
    ball(op, 'beak', (0, .02, -.035), (.1, .07, .045), 20)
    limbs(r, b, w, .13, (.31, -.12, .3), 'beak')
# ---------- Gumdrop Gus, a gumball machine ----------
def gumball():
    w = 'gumball'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    lathe(b, 'red', smooth_profile([(0, 0), (.25, 0), (.28, .04), (.22, .12), (.17, .17), (.2, .22), (.23, .25), (0, .26)], 4)); ring(b, 'gold', (0, 0, .235), .225, .02)
    ball(b, 'globe', (0, 0, .5), (.315, .315, .3), 36)
    cols = ['blue', 'pink', 'gold', 'green', 'beak', 'plum', 'white']
    for i in range(64):  # sweets all round, but not in his face
        z = 1 - 2 * (i + .5) / 64; a = i * 2.39996; q = math.sqrt(1 - z * z); v = Vector((q * math.cos(a), q * math.sin(a), z))
        if v.y < -.42 or z > .86 or z < -.8: continue
        ball(b, cols[i % 7], (v.x * .278, v.y * .278, .5 + v.z * .265), .052, 12)
    c = empty(w + '_lid', b, (0, 0, .755)); lathe(c, 'red', smooth_profile([(.2, -.01), (.21, .02), (.15, .07), (.05, .095), (0, .098)], 4)); ball(c, 'gold', (0, 0, .12), .042, 16)
    box(b, 'gold', (0, -.225, .1), (.11, .05, .08), .015, 2); ball(b, 'ink', (0, -.253, .1), (.03, .012, .022), 12)
    face(b, w, (0, -.26, .55), .11, .088, 'lidred', .04); limbs(r, b, w, .12, (.27, -.04, .22), 'red')
# ---------- Curdle Carl, a milk carton ----------
def carton():
    w = 'carton'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    box(b, 'carton', (0, 0, .25), (.5, .42, .5), .03); box(b, 'sky', (0, 0, .07), (.512, .432, .14), .03)
    vs = [(-.245, -.205, 0), (.245, -.205, 0), (.245, .205, 0), (-.245, .205, 0), (-.245, 0, .2), (.245, 0, .2)]
    c = empty(w + '_lid', b, (0, 0, .49)); me = bpy.data.meshes.new('roof'); me.from_pydata(vs, [], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (3, 2, 1, 0)]); o = bpy.data.objects.new('roof', me); C.collection.objects.link(o); link(o, c, 'sky', False)
    box(c, 'carton', (0, 0, .225), (.5, .04, .09), .01, 2); k = lathe(c, 'red', [(0, .05), (.055, .05), (.062, .04), (.062, 0), (0, 0)], 20); k.location = (.1, -.115, .1); k.rotation_euler.x = .77
    for x, z, q in ((.262, .3, .07), (.262, .2, .045), (-.262, .33, .06), (-.262, .22, .08)): ball(b, 'ink', (x * .955, .02, z), (.006, q, q * .8), 14)
    face(b, w, (0, -.195, .37), .105, .086, 'lidsky'); limbs(r, b, w, .12, (.26, -.03, .24), 'sky')
# ---------- Count Aubergine ----------
def aubergine():
    w = 'aubergine'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    lathe(b, 'plum', smooth_profile([(0, 0), (.2, .02), (.32, .14), (.34, .28), (.27, .46), (.2, .6), (.15, .72), (0, .76)]))
    c = empty(w + '_lid', b, (0, 0, .7)); lathe(c, 'dark', smooth_profile([(.165, -.02), (.15, .05), (.08, .085), (0, .09)], 4)); tube(c, 'dark', [(0, 0, .07), (.01, 0, .14), (.06, 0, .19)], .032, [1.2, .9, 1.1])
    for i in range(6): a = i * pi / 3; k = ball(c, 'dark', (math.cos(a) * .165, math.sin(a) * .165, -.045), (.06, .022, .075), 14); k.rotation_euler = (0, 0, a + pi / 2)
    for s in (1, -1): tube(b, 'ink', [(s * .02, -.305, .1), (s * .09, -.3, .135), (s * .1, -.3, .07)], .024, [.5, 1.4, 1.2])  # a bow tie
    ball(b, 'gold', (0, -.315, .102), .028, 12)
    face(b, w, (0, -.265, .43), .102, .086, 'lidplum', -.12); limbs(r, b, w, .12, (.31, -.04, .24), 'ink')
# ---------- Tick-Tock Tess, an alarm clock ----------
def clock():
    w = 'clock'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    k = lathe(b, 'teal', smooth_profile([(0, -.13), (.3, -.13), (.34, -.09), (.345, .09), (.3, .14), (0, .16)], 4)); k.location.z = .34; k.rotation_euler.x = -pi / 2
    k = lathe(b, 'cream', [(0, -.012), (.285, -.012), (.285, .02)]); k.location = (0, -.135, .34); k.rotation_euler.x = -pi / 2
    ring(b, 'gold', (0, -.135, .34), .295, .022, (pi / 2, 0, 0))
    for i in range(12): a = i * pi / 6; ball(b, 'ink', (math.sin(a) * .25, -.148, .34 + math.cos(a) * .25), .017 if i % 3 else .026, 10)
    c = empty(w + '_lid', b, (0, 0, .66))
    for s in (1, -1): k = lathe(c, 'gold', smooth_profile([(.12, 0), (.115, .05), (.07, .1), (0, .115)], 4), 28); k.location = (s * .16, 0, -.01); k.rotation_euler.y = s * .5; tube(b, 'gold', [(s * .1, 0, .6), (s * .15, 0, .68)], .018)
    tube(c, 'gold', [(0, 0, -.02), (0, 0, .07)], .014); ball(c, 'ink', (0, 0, .09), (.045, .03, .03), 14)
    face(b, w, (0, -.115, .4), .112, .088, 'lidteal'); limbs(r, b, w, .15, (.33, 0, .25), 'gold')
# ---------- Ginger Bert ----------
def gingerbread():
    w = 'gingerbread'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    blob(b, 'ginger', [((0, 0, .17), (.26, .125, .2)), ((0, 0, .05), (.2, .115, .09)), ((0, 0, .55), (.3, .135, .27)), ((0, 0, .33), (.17, .12, .1))], .014, 8, .45)
    tube(b, 'icing', [(x * .045, -.128 + abs(x) * .003, .035 + (i % 2) * .035) for i, x in enumerate(range(-4, 5))], .012)
    for z, m in ((.13, 'red'), (.215, 'green')): ball(b, m, (0, -.13, z), (.032, .022, .032), 14)
    tube(b, 'icing', [(math.sin(a) * .262, -.075, .55 + math.cos(a) * .235) for a in [i * .3 - 1.5 for i in range(11)]], .012)
    c = empty(w + '_lid', b, (0, 0, .8)); lathe(c, 'cream', smooth_profile([(.13, -.03), (.135, .06), (.13, .08)], 4)); blob(c, 'cream', [((math.cos(a) * .1, math.sin(a) * .1, .13), .09) for a in (0, 1.26, 2.51, 3.77, 5.03)] + [((0, 0, .16), .11)], .012, 4, .4)
    for s in (1, -1): k = ball(b, 'red', (s * .055, -.13, .325), (.055, .03, .036), 14); k.rotation_euler.y = s * .3
    ball(b, 'gold', (0, -.15, .325), .022, 12)
    face(b, w, (0, -.1, .61), .104, .085, 'lidginger'); limbs(r, b, w, .11, (.24, 0, .24), 'icing')
# ---------- Enzo Espresso, a coffee pot ----------
def moka():
    w = 'moka'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    def octo(p, m, pts): o = lathe(p, m, pts, 8); o.rotation_euler.z = pi / 8; o.data.shade_flat(); return o
    octo(b, 'iron', [(0, 0), (.3, 0), (.31, .02), (.235, .22), (0, .22)]); lathe(b, 'gold', [(0, .2), (.225, .2), (.235, .215), (.235, .25), (.225, .265), (0, .265)])
    octo(b, 'iron', [(0, .25), (.235, .25), (.29, .36), (.315, .62), (.3, .63), (0, .63)])
    tube(b, 'ink', [(-.28, 0, .6), (-.46, 0, .62), (-.5, 0, .45), (-.44, 0, .28)], .035, [1, 1.1, 1.1, .8]); ball(b, 'gold', (.255, 0, .11), (.02, .03, .03), 12)
    blob(b, 'iron', chain((.26, 0, .56), (.4, 0, .64), .075, .035), .012, 3)
    c = empty(w + '_lid', b, (0, 0, .635)); octo(c, 'iron', [(.31, -.005), (.31, .015), (.1, .085), (0, .09)]); lathe(c, 'ink', smooth_profile([(.03, .08), (.028, .11), (.055, .14), (.04, .175), (0, .18)], 4), 20)
    face(b, w, (0, -.225, .5), .1, .084, 'lidiron', -.05); limbs(r, b, w, .13, (.27, -.06, .3), 'ink')
# ---------- Ava Cado ----------
def avocado():
    w = 'avocado'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25))
    pear = [(0, 0), (.24, .02), (.345, .17), (.32, .34), (.22, .54), (.15, .68), (0, .74)]
    k = lathe(b, 'avoskin', smooth_profile(pear)); k.scale.y = .62
    k = lathe(b, 'avoflesh', smooth_profile([(x * .9, .035 + z * .905) for x, z in pear])); k.scale.y = .6; k.location.y = -.05
    ball(b, 'pit', (0, -.2, .135), (.1, .085, .1), 24)
    c = empty(w + '_lid', b, (0, 0, .72)); tube(c, 'pit', [(0, 0, 0), (0, 0, .05), (.01, 0, .08)], .018)
    for s in (1, -1): k = ball(c, 'green', (s * .075, 0, .095), (.085, .035, .014), 16); k.rotation_euler.y = -s * .45
    face(b, w, (0, -.155, .475), .092, .08, 'lidavo', -.12); limbs(r, b, w, .13, (.31, 0, .22), 'petal')
# ---------- Gourdon, a pumpkin ----------
def pumpkin():
    w = 'pumpkin'; r = empty(w); b = empty(w + '_body', r, (0, 0, .25)); seg, rows = 96, 24; vs = []
    for j in range(rows + 1):
        t = j / rows; u = 2 * t - 1; R = .395 * max(0, 1 - abs(u) ** 2.6) ** .5; z = .28 + .28 * u - .05 * (1 if u > 0 else -1) * max(0, abs(u) - .7) * (1 - min(1, R / .3))
        for i in range(seg): a = i * 2 * pi / seg; q = R * (.93 + .07 * abs(math.cos(a * 5 + pi / 2))); vs.append((q * math.cos(a), q * math.sin(a), z))
    me = bpy.data.meshes.new('gourd'); me.from_pydata(vs, [], [(j * seg + i, j * seg + (i + 1) % seg, (j + 1) * seg + (i + 1) % seg, (j + 1) * seg + i) for j in range(rows) for i in range(seg)])
    o = bpy.data.objects.new('gourd', me); C.collection.objects.link(o); link(o, b, 'pumpkin')
    c = empty(w + '_lid', b, (0, 0, .55)); tube(c, 'dark', [(0, 0, -.03), (0, 0, .06), (.03, 0, .12), (.09, 0, .15)], .045, [1.4, .9, .8, 1])
    k = ball(c, 'green', (-.1, -.03, .035), (.1, .07, .014), 16); k.rotation_euler = (0, .3, .3)
    tube(c, 'green', [(.03, -.02, .02), (.12, -.05, .06), (.17, -.04, .0), (.22, -.06, .04), (.21, -.07, .08)], .011)
    face(b, w, (0, -.335, .33), .118, .092, 'lidpumpkin'); limbs(r, b, w, .14, (.36, -.06, .25), 'dark')
# ---------- The cat ----------
def cat():
    w = 'cat'; r = empty(w); b = empty(w + '_body', r)
    blob(b, 'fur', [((0, .1, .55), (.72, .62, .62)), ((0, .02, 1.05), (.6, .52, .6)), ((0, -.03, 1.45), (.44, .4, .4))], .05, 10, .5); blob(b, 'pale', [((0, -.26, 1.12), (.36, .3, .46)), ((0, -.24, .7), (.42, .36, .4))], .04, 8, .5)
    h = empty(w + '_head', b, (0, -.12, 1.78))
    blob(h, 'fur', [((0, 0, .12), (.6, .5, .5)), ((.3, -.1, -.02), .3), ((-.3, -.1, -.02), .3)] + [q for s in (1, -1) for q in chain((s * .33, .02, .42), (s * .47, .03, .86), .2, .035, 9)], .035, 6, .5)
    blob(h, 'pale', [((.14, -.45, -.09), (.2, .17, .16)), ((-.14, -.45, -.09), (.2, .17, .16)), ((0, -.4, -.23), (.16, .14, .1))], .025, 6, .5)
    ball(h, 'nose', (0, -.62, .02), (.07, .045, .05), 16)
    for s, n in ((1, 'L'), (-1, 'R')):
        k = ball(h, 'nose', (s * .4, -.075, .57), (.07, .03, .15), 14); k.rotation_euler.y = s * .3
        e = empty(f'{w}_eye{n}', h, (s * .235, -.4, .2)); ball(e, 'cateye', (0, 0, 0), (.15, .12, .16)); p = empty(f'{w}_pupil{n}', e); ball(p, 'ink', (0, -.085, 0), (.045, .05, .12)); ball(p, 'white', (.03, -.128, .06), .022, 10)
        l = empty(f'{w}_lid{n}', e); ball(l, 'fur', (0, .012, .075), (.165, .13, .105)); l.rotation_euler.x = .1
        for i in (-1, 0, 1): tube(h, 'white', [(s * .22, -.55, -.08 + i * .03), (s * .55, -.6, -.06 + i * .09), (s * .92, -.5, -.1 + i * .16)], .009, [1, .8, .3])
        a = empty(f'{w}_arm{n}', b, (s * .4, -.2, 1.1)); blob(a, 'fur', chain((0, 0, 0), (0, -.5, -.05), .19, .15), .035, 6, .5)
        q = empty(f'{w}_paw{n}', a, (0, -.55, -.05)); blob(q, 'pale', [((0, 0, 0), (.2, .19, .15))] + [((x, -.15, -.02), .083) for x in (-.12, 0, .12)], .022, 5, .5)
    t = empty(w + '_tail', b, (.2, .6, .4)); blob(t, 'fur', chain((0, 0, 0), (.5, .4, .1), .16, .15) + chain((.5, .4, .1), (.75, .4, .7), .15, .14) + chain((.75, .4, .7), (.55, .35, 1.2), .14, .11), .04, 8, .5)

cast = [teapot, cactus, toaster, duck, gumball, carton, aubergine, clock, gingerbread, moka, avocado, pumpkin, cat]
for f in cast: f()
# One mesh per moving part keeps the game fast on phones.
for e in [o for o in bpy.data.objects if o.type == 'EMPTY']:
    kids = [o for o in e.children if o.type == 'MESH']
    if len(kids) < 2: continue
    for x in C.selected_objects: x.select_set(False)
    for o in kids: o.select_set(True)
    C.view_layer.objects.active = kids[0]; bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_animations=False)
tris = {e.name: sum(len(p.vertices) - 2 for o in e.children_recursive if o.type == 'MESH' for p in o.data.polygons) for e in bpy.data.objects if e.type == 'EMPTY' and not e.parent}
print('TRIS', tris, 'KB', os.path.getsize(out) // 1024)

# ---------- Preview pictures ----------
for i, f in enumerate(cast[:-1]): bpy.data.objects[f.__name__].location = ((i % 6 - 2.5) * 1.25, i // 6 * -1.5, 0)
bpy.data.objects['cat'].location = (0, 3, -.1)
bpy.ops.mesh.primitive_plane_add(size=40); link(C.object, None, None); fl = mat('floor', '#e9d3ad', .7); C.object.data.materials.append(fl)
W = bpy.data.worlds.new('w'); C.scene.world = W; W.node_tree.nodes['Background'].inputs[0].default_value = (.16, .3, .33, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .9
for at, power, size, col in (((-3, -4, 5), 420, 3, (1, .9, .75)), ((4, -3, 3), 180, 3, (.75, .85, 1)), ((0, 5, 5), 420, 2, (1, .75, .55))):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = power; l.size = size; l.color = col; o = bpy.data.objects.new('l', l); C.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector((0, 0, .6)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); C.collection.objects.link(cam); C.scene.camera = cam; S = C.scene
S.render.engine = 'BLENDER_EEVEE'; S.eevee.taa_render_samples = 32; S.view_settings.view_transform = 'AgX'
def shoot(name, at, look, lens, size):
    cam.location = at; cam.rotation_euler = (Vector(look) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens; S.render.resolution_x, S.render.resolution_y = size; S.render.filepath = os.path.join(shots, name); bpy.ops.render.render(write_still=True)
shoot('cast.png', (0, -10.5, 4.6), (0, -.6, .55), 48, (1700, 900))
