"""Builds the props of Table Runners in Blender and exports them for the game.
Run: blender --background --factory-startup --python art/build_props.py -- <out.glb> <preview folder>
Then shrink it: npx @gltf-transform/cli quantize <out.glb> <out.glb>
As in build_models.py, -Y here is +Z in the game, and moving parts hang under named empties.
All colour is painted on the vertices, so five materials do for everything and there are no textures."""
import bmesh, bpy, math, os, random, sys
from mathutils import Matrix, Vector, noise
out, shots = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
C = bpy.context; pi = math.pi; random.seed(7)

def rgb(h):
    if not isinstance(h, str): return h
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
def mix(a, b, t): a, b, t = rgb(a), rgb(b), min(1, max(0, t)); return tuple(p + (q - p) * t for p, q in zip(a, b))
def step(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def mat(name, rough, metal=0, alpha=1):
    m = bpy.data.materials.new(name); b = m.node_tree.nodes['Principled BSDF']; m.use_backface_culling = True
    v = m.node_tree.nodes.new('ShaderNodeVertexColor'); v.layer_name = 'Color'; m.node_tree.links.new(v.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Alpha'].default_value = alpha
    if alpha < 1: m.surface_render_method = 'BLENDED'
    return m
# The game gives `film` its see-through look, and dyes `sleeve` in the colour of whoever thumps.
M = dict(matte=mat('matte', .72), gloss=mat('gloss', .24), metal=mat('metal', .24, 1), film=mat('film', .12, 0, .35), sleeve=mat('sleeve', .85))

def paint(o, colour, hard=False):
    """colour: a hex, or a function of a point. hard keeps every face in one flat colour, for inlays."""
    me = o.data
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    at = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for f in me.polygons:
        for i in f.loop_indices:
            c = colour(f.center if hard else me.vertices[me.loops[i].vertex_index].co) if callable(colour) else colour
            at.data[i].color = (*rgb(c), 1)
    me.color_attributes.active_color = at
def done(o, parent, m, colour, hard=False, sharp=50):
    paint(o, colour, hard); o.data.materials.clear(); o.data.materials.append(M[m]); o.parent = parent
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(sharp)); return o
def mesh(vs, fs):
    me = bpy.data.meshes.new('part'); me.from_pydata(vs, [], fs)
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); b.to_mesh(me); b.free(); me.validate(); me.update()
    o = bpy.data.objects.new('part', me); C.collection.objects.link(o); return o
def empty(name, parent=None, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); C.collection.objects.link(o); o.parent = parent; o.location = at; return o
def lathe(p, m, colour, pts, seg=32, **k):
    """Turned about Z, outside first if the points go up. Points on the axis become one vertex."""
    vs, rows = [], []
    for r, z in pts:
        n = 1 if r < 1e-5 else seg; rows.append([len(vs) + a for a in range(n)])
        vs += [(r * math.cos(a * 2 * pi / seg), r * math.sin(a * 2 * pi / seg), z) for a in range(n)]
    fs = []
    for A, B in zip(rows, rows[1:]):
        for a in range(seg):
            b = (a + 1) % seg; q = [A[a % len(A)], A[b % len(A)], B[b % len(B)], B[a % len(B)]]
            q = list(dict.fromkeys(q))
            if len(q) > 2: fs.append(q)
    return done(mesh(vs, fs), p, m, colour, **k)
def curve(pts, n=3):
    """A smooth line through the points."""
    res = []
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            res.append(tuple(.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3) for p, q, r, s in zip(a, b, c, d)))
    return res + [tuple(pts[-1])]
def turned(pts, n=3): return [(max(r, 0) if r > 1e-4 else 0, z) for r, z in curve(pts, n)]
def tube(p, m, colour, pts, radius, seg=10, n=3, closed=False, **k):
    """radius: a number, or a function of 0..1 along the line."""
    path = [Vector(q) for q in (pts if closed else curve(pts, n))]; N = len(path); vs, fs = [], []; up = None
    for i, q in enumerate(path):
        d = (path[(i + 1) % N] - path[i - 1] if closed else path[min(i + 1, N - 1)] - path[max(i - 1, 0)]).normalized()
        up = (up - d * up.dot(d)).normalized() if up else d.orthogonal().normalized()
        side = d.cross(up); r = radius(i / (N - 1)) if callable(radius) else radius
        vs += [q + (up * math.cos(a * 2 * pi / seg) + side * math.sin(a * 2 * pi / seg)) * r for a in range(seg)]
    for i in range(N if closed else N - 1):
        for a in range(seg): b = (a + 1) % seg; j = (i + 1) % N; fs.append((i * seg + a, i * seg + b, j * seg + b, j * seg + a))
    if not closed: fs += [tuple(reversed(range(seg))), tuple((N - 1) * seg + a for a in range(seg))]
    return done(mesh(vs, fs), p, m, colour, **{'sharp': 80, **k})
def hoop(p, m, colour, R, z, r, seg=36, thick=6): return tube(p, m, colour, [(R * math.cos(a * 2 * pi / seg), R * math.sin(a * 2 * pi / seg), z) for a in range(seg)], r, thick, closed=True)
def ball(p, m, colour, at, s, seg=20, turn=None):
    s = (s, s, s) if isinstance(s, (int, float)) else s; rows = seg // 2
    o = lathe(p, m, colour, [(math.sin(pi * i / rows) * (0 if i in (0, rows) else 1), -math.cos(pi * i / rows)) for i in range(rows + 1)], seg)
    o.data.transform(Matrix.Translation(at) @ (turn or Matrix()) @ Matrix.Diagonal((*s, 1))); o.data.update()
    paint(o, colour); return o
def grain(a, b, size=1.0, along=.12):
    """Wood: long streaks of a darker colour."""
    return lambda v: mix(a, b, .5 + 1.1 * noise.noise(Vector((v.x * 9, v.y * 9, v.z * 9 * along)) * size))
GOLD, SILVER = '#e8b23a', '#dfe5ea'

# ---------- Runaway baguette ----------
def baguette():
    e = empty('baguette'); L, R, rows, seg = .68, .19, 60, 24; vs, info = [], []
    cuts = [-.46, -.23, 0, .23, .46]
    for i in range(rows + 1):
        u = -math.cos(pi * i / rows); s = u * L; prof = R * max(0, 1 - abs(u) ** 3.4) ** .55
        for a in range(seg):
            t = a * 2 * pi / seg; w = (t + pi) % (2 * pi) - pi  # 0 is the top
            open_ = lip = 0
            for c in cuts:
                d = s - c - w * .115; wide = .052 * max(0, 1 - (w / 1.25) ** 2) ** .5
                if wide > 0: open_ = max(open_, 1 - step(wide * .55, wide, abs(d))); lip = max(lip, 1 - min(1, abs(d - wide * 1.15) / .03)) if wide > .02 else lip
            r = prof * (1 + .05 * lip - .1 * open_ + .03 * noise.noise(Vector((s * 7, math.cos(t) * 2, math.sin(t) * 2))))
            flat = 1 - .1 * step(.55, 1, -math.cos(t))
            vs.append((s, r * math.sin(t), r * math.cos(t) * flat)); info.append((u, t, open_, lip))
    o = mesh(vs, [(i * seg + a, (i + 1) * seg + a, (i + 1) * seg + (a + 1) % seg, i * seg + (a + 1) % seg) for i in range(rows) for a in range(seg)])
    tint = {}
    for v, (u, t, open_, lip) in zip(o.data.vertices, info):
        n = noise.noise(v.co * 11); c = mix('#c9812f', '#a85f20', .45 + n); c = mix(c, '#7d4316', step(.84, 1, abs(u))); c = mix(c, '#8a4a18', lip * .8)
        c = mix(c, '#e9c890', step(.5, 1, -math.cos(t)) * .5); tint[tuple(round(x, 5) for x in v.co)] = mix(c, mix('#f6dfae', '#ecc887', .5 + n), open_)
    done(o, e, 'matte', lambda co: tint[tuple(round(x, 5) for x in co)], sharp=180)
    return e
# ---------- Bubble wrap: a ball with a window for the face, and a ribbon ----------
def wrap():
    e = empty('wrap'); mid, size, seg = Vector((0, 0, .68)), Vector((.77, .63, .76)), 32
    axis = Matrix.Rotation(-.1, 4, 'X') @ Matrix.Rotation(pi / 2, 4, 'X'); edge = .84
    def on(t, a, lift=0):  # t: angle away from the middle of the window
        d = axis @ Vector((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t))); d.normalize()
        n = Vector((d.x / size.x, d.y / size.y, d.z / size.z)).normalized()
        return mid + Vector((d.x * size.x, d.y * size.y, d.z * size.z)) + n * lift, n
    rows = 11; vs = [on(edge + (pi - edge) * i / rows, a * 2 * pi / seg)[0] for i in range(rows) for a in range(seg)] + [on(pi, 0)[0]]
    fs = [(i * seg + a, (i + 1) * seg + a, (i + 1) * seg + (a + 1) % seg, i * seg + (a + 1) % seg) for i in range(rows - 1) for a in range(seg)] + [((rows - 1) * seg + a, rows * seg, (rows - 1) * seg + (a + 1) % seg) for a in range(seg)]
    done(mesh(vs, fs), e, 'film', '#cfeeff')
    tube(e, 'film', '#e8f8ff', [on(edge, a * 2 * pi / 40)[0] for a in range(40)], .02, 6, closed=True)
    spots = []; N = 165
    for i in range(N):
        t = math.acos(1 - 2 * (i + .5) / N); a = i * pi * (3 - 5 ** .5); q, n = on(t, a)
        if t < edge + .13 or q.z < .06 or (abs(q.x) < .1 and (q.z > .7 or q.y > 0)): continue
        spots.append((q, n))
    random.shuffle(spots); e['bubbles'] = len(spots) * 24  # triangles, all at the end, so the game can pop them one by one
    for q, n in spots:
        turn = n.to_track_quat('Z', 'Y').to_matrix().to_4x4(); r = .072
        o = lathe(e, 'film', '#dff5ff', [(math.cos(k * pi / 4) * r if k < 2 else 0, math.sin(k * pi / 4) * r * .75) for k in range(3)], 8, sharp=180); o.data.transform(Matrix.Translation(q - n * .012) @ turn); o.data.update()
    # The ribbon goes over the top and down the back, never across the face.
    band = [on(edge + .03 + (pi - edge + .7) * i / 20, pi / 2, .03) for i in range(21)]; w = .055; vs = []
    for q, n in band: vs += [q + Vector((-w, 0, 0)), q + Vector((w, 0, 0))]
    o = mesh(vs, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(20)]); sol = o.modifiers.new('s', 'SOLIDIFY'); sol.thickness = .014; sol.offset = 0
    C.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='s'); done(o, e, 'gloss', '#ff5d7a')
    q = on(pi / 2 - .1, pi / 2, .05)[0]
    for s in (1, -1):
        tube(e, 'gloss', '#ff5d7a', [q + Vector(v) for v in ((0, 0, 0), (s * .1, 0, .1), (s * .21, 0, .1), (s * .21, 0, .01), (s * .1, 0, -.01), (0, 0, 0))], lambda t: .022 + .022 * math.sin(t * pi), 8)
        tube(e, 'gloss', '#e8415f', [q + Vector(v) for v in ((0, -.01, 0), (s * .08, -.06, -.01), (s * .15, -.09, -.07))], lambda t: .018 + .012 * t, 8)
    ball(e, 'gloss', '#ff87a0', q + Vector((0, -.01, .015)), (.05, .05, .045), 14); return e
# ---------- Party horn, blowing towards the front ----------
def horn():
    e = empty('horn'); R = .15
    loop = [(0, .5, 0), (0, .3, 0), (.0, .12, 0)] + [(.055 * k / 8, .12 - math.sin(k * pi / 4) * R, R - math.cos(k * pi / 4) * R) for k in range(1, 9)] + [(.055, -.08, 0), (.055, -.2, 0)]
    tube(e, 'metal', GOLD, loop, .04, 10, 2)
    lip = turned([(.04, .15), (.055, .3), (.1, .45), (.19, .57), (.32, .64), (.355, .645)], 3)
    o = lathe(e, 'metal', GOLD, lip[::2] + lip[-1:], 30); i = lathe(e, 'gloss', lambda v: mix('#5e1020', '#e23b4d', step(.05, .3, (v.x ** 2 + v.y ** 2) ** .5)), [(r - .012, z + .006) for r, z in lip[::2] + lip[-1:]][::-1], 30)
    h = hoop(e, 'metal', GOLD, .352, .648, .022, 30, 5)
    for x in (o, i, h): x.data.transform(Matrix.Translation((.055, 0, 0)) @ Matrix.Rotation(pi / 2, 4, 'X')); x.data.update()
    b = empty('horn_bulb', e, (0, .5, 0))
    for f in (lathe(b, 'metal', GOLD, turned([(.04, -.03), (.075, -.02), (.08, .03), (.06, .06)], 3), 24), lathe(b, 'gloss', '#d9302c', turned([(.055, .03), (.1, .07), (.19, .19), (.185, .34), (.1, .44), (0, .455)], 3), 28), hoop(b, 'gloss', '#a81f22', .194, .245, .014, 28, 6)):
        f.data.transform(Matrix.Rotation(-pi / 2, 4, 'X')); f.data.update()
    for s in (1, -1): tube(e, 'gloss', '#58c4ff', [(0, .36, -.03), (s * .05, .36, -.09), (s * .06, .37, -.17), (s * .1, .35, -.25)], lambda t: .016 + .014 * t, 8)
    ball(e, 'gloss', '#58c4ff', (0, .36, -.025), (.058, .04, .045), 14); return e
# ---------- Trading places: a silver dome ----------
def dome():
    e = empty('dome'); wall = turned([(.66, .035), (.63, .1), (.615, .2), (.64, .34), (.64, .45), (.585, .78), (.42, 1.08), (.2, 1.215), (0, 1.24)], 3)
    lathe(e, 'metal', lambda v: mix(SILVER, '#aeb9c6', step(.12, 0, abs(v.z - .3) - .02) * .25), wall, 40)
    lathe(e, 'metal', '#8f9aa8', [(r * .965, z * .975) for r, z in wall[::2]][::-1], 20)
    for z, R, r, c in ((.03, .665, .034, GOLD), (.2, .618, .016, GOLD), (.46, .642, .014, GOLD)): hoop(e, 'metal', c, R, z, r, 40, 5)
    lathe(e, 'metal', GOLD, turned([(.17, 1.215), (.15, 1.25), (.05, 1.265), (.04, 1.31), (.075, 1.345), (.105, 1.4), (.075, 1.465), (0, 1.485)], 3), 20); return e
# ---------- Lazy Susan ----------
def platter():
    e = empty('platter'); W = 24
    def wood(c):
        r = (c.x ** 2 + c.y ** 2) ** .5; a = math.atan2(c.y, c.x); k = int((a / (2 * pi) + 1) * W) % 2; n = noise.noise(Vector((c.x * 2.3, c.y * 2.3, k * 5))) * .7 + .5
        return '#f4e2bd' if .62 < r < .74 or 2.42 < r < 2.54 else mix('#8a4a22', '#a7602f', n) if k else mix('#cf8d4c', '#e0a362', n) if .74 < r < 2.42 else mix('#9a5627', '#b56c36', n)
    rings = [0, .62, .74, 2.42, 2.54, 2.74]
    lathe(e, 'gloss', wood, [(r, .1) for r in reversed(rings)], 48, hard=True)
    lathe(e, 'gloss', wood, turned([(2.2, 0), (2.62, -.005), (2.86, .04), (2.93, .11), (2.88, .165), (2.8, .15), (2.74, .1)], 2), 60)
    hoop(e, 'metal', GOLD, 2.93, .1, .028, 60, 5)
    lathe(e, 'metal', GOLD, turned([(.24, .1), (.22, .14), (.08, .165), (.06, .22), (.12, .27), (.13, .33), (.07, .385), (0, .395)], 3), 20); return e
# ---------- Pepper mill: the head twists ----------
def mill():
    e = empty('mill'); w = grain('#7a3f22', '#54281a')
    lathe(e, 'gloss', w, [(0, 0)] + turned([(.24, 0), (.3, .03), (.315, .1), (.26, .16), (.235, .2), (.255, .25), (.2, .42), (.155, .62), (.175, .82), (.245, .96), (.26, 1.02)], 3), 24)
    for z, R in ((.2, .238), (.98, .252)): hoop(e, 'gloss', '#e0a362', R, z, .013, 24, 5)
    t = empty('mill_top', e, (0, 0, 1.03))
    lathe(t, 'metal', SILVER, [(.255, -.015), (.275, 0), (.275, .035), (.255, .05)], 24)
    lathe(t, 'gloss', w, turned([(.25, .045), (.275, .1), (.27, .2), (.2, .31), (.085, .375), (.07, .41)], 3), 24)
    lathe(t, 'metal', SILVER, turned([(.075, .39), (.07, .42), (.105, .47), (.1, .53), (.05, .575), (0, .58)], 3), 18)
    return e
# ---------- Honey dipper, dripping ----------
def dipper():
    e = empty('dipper'); pts = []; H, N = .56, 7
    def big(z): return .13 + .1 * math.sin(pi * min(1, max(0, z / H)) ** .85)
    for i in range(N):
        z = i * H / N; h = H / N
        for f, k in ((.0, .6), (.12, .95), (.38, 1), (.62, .95), (.74, .6)): pts.append((big(z + h * f) * k, z + h * f))
    lathe(e, 'matte', grain('#d79a55', '#b97a3a'), [(0, 0)] + pts + turned([(.08, H), (.045, H + .06), (.04, 1.1), (.05, 1.45), (.062, 1.5), (.07, 1.55), (.045, 1.61), (0, 1.62)], 2), 18, sharp=85)
    seg, rows, vs = 28, 7, []
    for i in range(rows + 1):
        for a in range(seg):
            t = a * 2 * pi / seg; topz = .27 + .1 * math.sin(3 * t) + .05 * math.sin(5 * t + 1); z = -.035 + (topz + .035) * i / rows
            r = (big(z) + .022) * min(1, (i / 2.2) ** .5) * (1 if i < rows else .93); vs.append((r * math.cos(t), r * math.sin(t), z))
    honey = lambda v: mix('#ffb81f', '#e88300', step(.3, -.05, v.z))
    done(mesh(vs, [(i * seg + a, i * seg + (a + 1) % seg, (i + 1) * seg + (a + 1) % seg, (i + 1) * seg + a) for i in range(rows) for a in range(seg)]), e, 'gloss', honey, sharp=180)
    lathe(e, 'gloss', '#f09a08', turned([(0, -.36), (.04, -.33), (.045, -.28), (.022, -.2), (.03, -.1), (.1, -.02), (.12, .02)], 2), 12); return e
# ---------- Dinner bell, held by the handle: the clapper swings ----------
def bell():
    e = empty('bell'); D = -1.3; shape = turned([(.62, 0), (.6, .05), (.5, .17), (.42, .36), (.38, .58), (.29, .74), (.12, .81), (.07, .82)], 3)
    lathe(e, 'metal', GOLD, [(r, z + D) for r, z in shape], 36); lathe(e, 'metal', '#a8741c', [(r - .025, z + D - .006) for r, z in shape[::2]][::-1], 20)
    for z, R, r in ((.005, .612, .026), (.3, .447, .012), (.35, .428, .012)): hoop(e, 'metal', GOLD, R, z + D, r, 36, 5)
    lathe(e, 'metal', GOLD, [(r, z + D) for r, z in turned([(.1, .8), (.13, .84), (.1, .88), (.07, .9)], 2)], 20)
    lathe(e, 'gloss', grain('#a02c2a', '#7b1d20'), [(r, z + D) for r, z in turned([(.07, .89), (.1, .95), (.075, 1.05), (.105, 1.22), (.12, 1.36), (.08, 1.5), (.07, 1.53)], 3)], 20)
    lathe(e, 'metal', GOLD, [(r, z + D) for r, z in turned([(.07, 1.52), (.085, 1.55), (.075, 1.61), (0, 1.63)], 2)], 18)
    c = empty('bell_clapper', e, (0, 0, D + .8)); tube(c, 'metal', GOLD, [(0, 0, 0), (0, 0, -.4), (0, 0, -.76)], .02, 8, 1); ball(c, 'metal', GOLD, (0, 0, -.8), (.11, .11, .12), 14); return e
# ---------- Comeback cork: the cork comes off ----------
def bottle():
    e = empty('bottle'); glass = lambda v: mix('#0f4a2c', '#2c8a50', step(.0, .8, v.z) * .55)
    lathe(e, 'gloss', glass, [(0, .04), (.12, .035)] + turned([(.2, 0), (.255, .03), (.265, .1), (.265, .54), (.235, .7), (.14, .88), (.092, 1.02), (.085, 1.12)], 3), 28)
    lathe(e, 'metal', GOLD, turned([(.104, .955), (.1, 1.02), (.093, 1.1), (.115, 1.12), (.118, 1.17), (.1, 1.19), (.06, 1.192)], 2), 24)
    hoop(e, 'metal', GOLD, .27, .15, .009, 28, 4); hoop(e, 'metal', GOLD, .27, .52, .009, 28, 4)
    lathe(e, 'matte', '#fff1cf', [(.268, .15), (.2705, .2), (.2705, .47), (.268, .52)], 28)
    for s in (-pi / 2, pi / 2):  # a red seal with a star, front and back
        T = Matrix.Rotation(s, 4, 'Z') @ Matrix.Translation((.268, 0, .335)) @ Matrix.Rotation(pi / 2, 4, 'Y')
        o = lathe(e, 'gloss', '#c9302c', [(.115, -.02), (.115, .008), (.1, .016), (0, .018)], 22); o.data.transform(T); o.data.update()
        star = [(0, 0, .034)] + [((.075 if k % 2 == 0 else .034) * math.cos(pi + k * pi / 5), (.075 if k % 2 == 0 else .034) * math.sin(pi + k * pi / 5), .017) for k in range(10)]
        o = done(mesh(star, [(0, 1 + k, 1 + (k + 1) % 10) for k in range(10)]), e, 'metal', GOLD, sharp=5); o.data.transform(T); o.data.update()
    c = empty('bottle_cork', e, (0, 0, 1.19)); lathe(c, 'matte', lambda v: mix('#d9a566', '#b57a3f', .5 + noise.noise(v * 40) * .6), turned([(0, -.06), (.07, -.06), (.075, .03), (.12, .06), (.128, .11), (.1, .155), (0, .17)], 3), 18); hoop(c, 'metal', GOLD, .08, .028, .01, 18, 5); return e
# ---------- Thumping fist: a glove with curled fingers, seen from the finish (+Y) ----------
def fist():
    e = empty('fist'); round_ = lambda r: lambda t: r * max(.02, 1 - abs(2 * t - 1) ** 7) ** .5
    glove = lambda v: mix('#d9c3a6', '#fff6e6', step(-.62, .05, v.z + .35 * abs(v.y)))
    ball(e, 'matte', glove, (0, -.1, .1), (.6, .47, .58), 22)
    for i, x in enumerate((-.46, -.155, .155, .46)):  # little finger last
        z = .05 * (i in (0, 3))
        tube(e, 'matte', glove, [(x * .9, -.32, -.3 + z), (x * .96, -.05, -.5 + z), (x, .28, -.46 + z), (x, .46, -.2), (x * .97, .44, .1), (x * .95, .3, .24)], round_(.185), 11, 3, sharp=180)
    tube(e, 'matte', '#fff6e6', [(.4, -.05, .1), (.62, .2, .16), (.52, .5, .2), (.2, .62, .17), (-.1, .6, .13)], round_(.18), 12, 4, sharp=180)
    lathe(e, 'matte', '#fff6e6', turned([(.36, .62), (.47, .66), (.52, .76), (.47, .86), (.4, .89)], 3), 28)
    lathe(e, 'sleeve', '#ffffff', turned([(.36, .86), (.5, .88), (.535, .93), (.535, 1.15), (.5, 1.2)], 2), 28)
    lathe(e, 'sleeve', lambda v: mix('#ffffff', '#c9c9c9', step(1.35, 1.15, v.z)), turned([(.45, 1.18), (.47, 1.3), (.5, 2.2), (.58, 3.4)], 2), 28)
    for z in (.965, 1.115): hoop(e, 'metal', GOLD, .537, z, .014, 28, 4)
    ball(e, 'metal', GOLD, (.2, .505, 1.04), (.06, .035, .06), 16); return e
# ---------- A rose for the encore ----------
def rose():
    e = empty('rose'); tube(e, 'matte', '#3b8a43', [(0, 0, 0), (.03, 0, .2), (0, .01, .42), (0, 0, .6)], .017, 8)
    lathe(e, 'matte', '#2f7d3a', turned([(.015, .57), (.05, .6), (.085, .64), (.02, .645)], 3), 14)
    for ring, (n, R, tall, lean) in enumerate(((3, .055, .17, .0), (4, .09, .17, .22), (5, .125, .15, .5))):
        for k in range(n):
            a = k * 2 * pi / n + ring * .6; R += .003; vs, U, V_ = [], 4, 4; span = 2 * pi / n * .8
            for j in range(V_ + 1):
                v = j / V_
                for i in range(U + 1):
                    u = i / U * 2 - 1; r = R * (.35 + .65 * math.sin(min(1, v * 1.4) * pi / 2)) + lean * .11 * v ** 2.2; z = .615 + tall * v * (1 - .22 * u * u * v); t = a + u * span * (.75 + .25 * math.sin(pi * min(v * 1.2, 1) / 2)); vs.append((r * math.cos(t), r * math.sin(t), z))
            o = mesh(vs, [(j * (U + 1) + i, j * (U + 1) + i + 1, (j + 1) * (U + 1) + i + 1, (j + 1) * (U + 1) + i) for j in range(V_) for i in range(U)]); sol = o.modifiers.new('s', 'SOLIDIFY'); sol.thickness = .009
            C.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='s'); done(o, e, 'matte', lambda v: mix('#a3122c', '#f2425c', step(.62, .78, v.z)))
    ball(e, 'matte', '#8c0f26', (0, 0, .685), (.045, .045, .06), 10)
    for s, z in ((1, .25), (-1, .37)): ball(e, 'matte', '#46a34a', (s * .088 + .015, 0, z + .03), (.09, .045, .01), 12, Matrix.Rotation(-s * .45, 4, 'Y'))
    return e

kinds = [baguette, wrap, horn, dome, platter, mill, dipper, bell, bottle, fist, rose]
roots = [f() for f in kinds]
# One mesh per moving part. Joining keeps the order, and so the order in which the bubbles pop.
for e in [o for o in bpy.data.objects if o.type == 'EMPTY']:
    kids = [o for o in e.children if o.type == 'MESH']
    for x in C.selected_objects: x.select_set(False)
    for o in kids: o.select_set(True)
    C.view_layer.objects.active = kids[0]
    if len(kids) > 1: bpy.ops.object.join()
    C.object.name = C.object.data.name = e.name + '_mesh'
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_animations=False, export_extras=True)
tris = {e.name: sum(len(p.vertices) - 2 for o in e.children_recursive if o.type == 'MESH' for p in o.data.polygons) for e in roots}
print('TRIS', sum(tris.values()), tris, 'KB', os.path.getsize(out) // 1024)

# ---------- Preview pictures ----------
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(shots, 'props.blend'))
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0)); done(C.object, None, 'matte', '#e9d3ad')
S = C.scene; W = bpy.data.worlds.new('w'); S.world = W; W.node_tree.nodes['Background'].inputs[0].default_value = (.5, .55, .6, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .7
for at, power, size, col in (((-3, -4, 5), 420, 3, (1, .9, .75)), ((4, -3, 3), 180, 3, (.75, .85, 1)), ((0, 5, 5), 420, 2, (1, .75, .55))):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = power; l.size = size; l.color = col; o = bpy.data.objects.new('l', l); C.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector((0, 0, .6)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); C.collection.objects.link(cam); S.camera = cam
S.render.engine = 'BLENDER_EEVEE'; S.eevee.taa_render_samples = 24; S.view_settings.view_transform = 'AgX'; S.render.resolution_x = S.render.resolution_y = 480
for f, r in zip(kinds, roots):
    for x in roots:
        for o in x.children_recursive: o.hide_render = x is not r
    pts = [o.matrix_world @ Vector(c) for o in r.children_recursive if o.type == 'MESH' for c in o.bound_box]
    lo, hi = (Vector([fn(p[i] for p in pts) for i in range(3)]) for fn in (min, max)); r.location.z -= lo.z; mid = (lo + hi) / 2 - Vector((0, 0, lo.z)); far = (hi - lo).length * 1.55
    if f is fist: r.rotation_euler.z = pi
    at = mid + Vector((.55, -1, .55)).normalized() * far; cam.location = at; cam.rotation_euler = (mid - at).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 50
    S.render.filepath = os.path.join(shots, f.__name__ + '.png'); bpy.ops.render.render(write_still=True)
