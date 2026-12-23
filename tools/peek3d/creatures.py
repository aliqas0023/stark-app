"""The ones that are not people: a robot, a cat, a panda, a little dinosaur and a ghost. All shaped here."""
from human import *
import bmesh
def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
def col(h): return np.array(rgb(h)[:3])
def fur_mat(rough=.45):
    m = hair_mat("#808080", rough, "fur"); nt = m.node_tree; h = [n for n in nt.nodes if n.type == "BSDF_HAIR_PRINCIPLED"][0]; a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = "tint"; nt.links.new(a.outputs["Color"], h.inputs["Color"]); return m
def newmesh(name, V, F, m, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], F); me.update()
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(F))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    if m: me.materials.append(m)
    return o
def blob(balls, m, voxel=.035, it=6, name="blob"):
    """One smooth body out of many balls: (x, y, z, rx, ry, rz[, tilt])."""
    parts = []
    for b in balls:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, location=b[:3], rotation=(0, math.radians(b[6]) if len(b) > 6 else 0, 0)); o = bpy.context.object; o.scale = b[3:6]; parts.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = voxel; bpy.ops.object.modifier_apply(modifier="r")
    s = o.modifiers.new("s", "SMOOTH"); s.iterations = it; s.factor = .6; bpy.ops.object.modifier_apply(modifier="s"); bpy.ops.object.shade_smooth(); o.name = name; o.data.materials.append(m); return o
def data(o):
    me = o.data; co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); return co, [tuple(p.vertices) for p in me.polygons]
def super_box(a, b, c, e1, e2, m, loc=(0, 0, 0), n=72, name="box"):
    f = lambda t, e: np.sign(t) * np.abs(t) ** e; V, F = [], []
    for i in range(n // 2 + 1):
        v = -math.pi / 2 + math.pi * i / (n // 2)
        for j in range(n):
            u = 2 * math.pi * j / n; V.append((loc[0] + a * f(math.cos(v), e1) * f(math.cos(u), e2), loc[1] + b * f(math.cos(v), e1) * f(math.sin(u), e2), loc[2] + c * f(math.sin(v), e1)))
    for i in range(n // 2):
        for j in range(n): F.append((i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))
    return newmesh(name, V, F, m)

class Creature:
    pivot = np.array([0, .05, -.9]); eye = (.4, -.8, .05); er = .2; eye_rot = 8
    def __init__(self):
        self.bone = bpy.data.objects.new("bone", None); bpy.context.collection.objects.link(self.bone); self.rng = np.random.default_rng(4); self.live = []; self.balls = []; self.lids = []
    def head(self, *obs):
        for o in obs: o.parent = self.bone
        return obs[0]
    def fur(self, o, n, length, comb, tint, r=.0062, kids=9, spread=.03, name="fur", bone=True, skip=None, frizz=.006):
        co, fs = data(o); tri = H.tris(fs); k, b = H.sample(co, tri, n, self.rng, None); p = H.at(co, tri, k, b); a, bb, c = co[tri[k, 0]], co[tri[k, 1]], co[tri[k, 2]]; no = unit(np.cross(bb - a, c - a))
        if skip is not None: ok = ~skip(p); p, no = p[ok], no[ok]
        L = length(p); d = unit(comb(p)); d = unit(d - no * (d * no).sum(1)[:, None]); s = np.linspace(0, 1, 6)[None, :, None]
        P = p[:, None] - no[:, None] * .01 + L[:, None, None] * (no[:, None] * (.62 * s - .32 * s * s) + d[:, None] * (.25 * s + .6 * s * s)); C = H.children(P, kids, spread, self.rng, .45, frizz)
        t = np.repeat(tint(p + self.rng.normal(size=p.shape) * .006), kids, 0) * self.rng.uniform(.82, 1.14, (len(p) * kids, 1)); return H.curves(name, C, r, fur_mat(), self.bone if bone else None, colors=np.clip(t, 0, 1))
    def set_eyes(self, iris, size, lid_color, slit=False, rough=.5):
        em = eye_mat(iris, size); lm = mat("lid", lid_color, rough=rough, sss=.2)
        for s in (-1, 1):
            c = (s * self.eye[0], self.eye[1], self.eye[2]); bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=1, location=c); o = bpy.context.object; o.scale = (self.er,) * 3; bpy.ops.object.shade_smooth(); o.data.materials.append(em); o.parent = self.bone; self.balls.append(o)
            for up in (1, -1):   # each lid is half a shell that turns around the eye
                V, F = [], []; n = 40
                for i in range(n // 2 + 1):
                    for j in range(n + 1):
                        a, b = math.pi * j / n, math.pi * i / (n // 2) / 2; V.append((math.cos(a) * math.cos(b), -math.sin(a) * math.cos(b), up * math.sin(b)))
                for i in range(n // 2):
                    for j in range(n): F.append((i * (n + 1) + j, i * (n + 1) + j + 1, (i + 1) * (n + 1) + j + 1, (i + 1) * (n + 1) + j))
                l = newmesh("lid", V, F, lm); l.location = c; l.scale = (self.er * 1.075,) * 3; l.parent = self.bone; so = l.modifiers.new("t", "SOLIDIFY"); so.thickness = .05; so.offset = 1; self.lids.append((l, s, up))
    def add(self, o): o.parent = self.bone; self.live.append(o); return o
    def pose(self, yaw=0, pitch=0, roll=0, gx=0, gy=0, **e):
        for o in self.live: bpy.data.objects.remove(o)
        self.live = []; R = Matrix([list(r) for r in rot(yaw * .85, pitch, roll)]).to_4x4(); T = Matrix.Translation(Vector(self.pivot)); self.bone.matrix_world = T @ R @ T.inverted()
        blink = e.get("blink", 0); sad = max(e.get("mouth_depression", 0), 0); wide = e.get("brows_up", 0)
        for o in self.balls: o.rotation_euler = Matrix([list(r) for r in rot(gx * 1.3, -gy * 1.3)]).to_euler()
        for l, s, up in self.lids:
            open_ = (34 + 12 * wide) if up > 0 else -44; shut = 2 if up > 0 else -1; happy = e.get("joy", 0)
            if happy: shut = 30 if up > 0 else 30; open_ = shut   # smiling eyes: the lower lid comes up
            a = open_ * (1 - blink) + shut * blink; tilt = 14 * sad * s if up > 0 else 0
            l.rotation_euler = (Matrix.Rotation(math.radians(tilt), 3, "Y") @ Matrix.Rotation(math.radians(-a), 3, "X")).to_euler()
        if self.lids and blink > .6:   # the seam of a closed eye: an arch when laughing, a soft bow when blinking
            if not hasattr(self, "seam"): self.seam = mat("seam", "#1a0f0c", rough=.6)
            j = e.get("joy", 0)
            for s in (-1, 1):
                R_ = self.er * 1.14; P = []
                for t in np.linspace(-1, 1, 13):
                    a = t * 1.02; z = (.30 - .55 * t * t) if j else (-.30 + .32 * t * t); f = math.sqrt(max(.02, 1 - z * z)); P.append((s * self.eye[0] + math.sin(a) * f * R_, self.eye[1] - math.cos(a) * f * R_, self.eye[2] + z * R_))
                self.line(P, .021, self.seam)
        self.face(e.get("mouth_corner_puller", 0), e.get("mouth_open", 0), sad, e.get("mouth_pursing", 0), e)
    def line(self, pts, r, m): return self.add(tube(pts, r, m, cyclic=False, radii=[.55] + [1] * (len(pts) - 2) + [.55]))

class Robot(Creature):
    def __init__(self):
        super().__init__(); sh = mat("shell", "#e8f0f4", rough=.25, coat=.8); gl = mat("glass", "#04101c", rough=.06, coat=1); dk = mat("joint", "#3c5d6e", rough=.35, metal=.9); te = mat("teal", "#1f9fb4", rough=.3, coat=.7)
        self.glow = mat("glow", "#4fe3f0", emit="#4fe3f0", power=4.5); self.head(super_box(1.02, .82, .78, .55, .55, sh)); self.head(super_box(.83, .3, .56, .5, .55, gl, (0, -.62, 0)))
        o = tube([(math.copysign(abs(math.cos(a)) ** .5, math.cos(a)) * .84, -.80, math.copysign(abs(math.sin(a)) ** .5, math.sin(a)) * .57) for a in np.linspace(0, 6.283, 60, endpoint=False)], .028, te); self.head(o)
        for s in (-1, 1):
            for r, d, x, m in ((.27, .2, 1.03, te), (.17, .1, 1.15, dk)):
                bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d, vertices=64, location=(s * x, 0, -.02), rotation=(0, math.pi / 2, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(m); b = o.modifiers.new("b", "BEVEL"); b.width = .045; b.segments = 4; self.head(o)
        self.head(tube([(0, 0, .74), (0, 0, .9), (0, 0, 1.08)], .035, dk, cyclic=False)); bpy.ops.mesh.primitive_uv_sphere_add(radius=.1, location=(0, 0, 1.14), segments=32, ring_count=20); o = bpy.context.object; bpy.ops.object.shade_smooth(); self.bulb = mat("bulb", "#4fe3f0", emit="#4fe3f0", power=3); o.data.materials.append(self.bulb); self.head(o)
        for i in range(3): bpy.ops.mesh.primitive_torus_add(major_radius=.3 + .02 * i, minor_radius=.06, location=(0, .02, -.83 - .11 * i), major_segments=64); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(dk)
        super_box(.82, .56, .62, .6, .7, sh, (0, .04, -1.72)); super_box(.3, .1, .16, .5, .6, gl, (0, -.52, -1.55)); tube([(-.14, -.63, -1.55), (0, -.635, -1.55), (.14, -.63, -1.55)], .03, self.glow, cyclic=False)
    def pose(self, yaw=0, pitch=0, roll=0, gx=0, gy=0, **e): self.g = (gx / 90, gy / 90); super().pose(yaw, pitch, roll, gx, gy, **e)
    def face(self, smile, open_, sad, purse, e):
        gx, gz = self.g[0] * 1.0, self.g[1] * .9; y = -.935; m = self.glow; bl = e.get("blink", 0)
        for s in (-1, 1):
            x, z = s * .36 + gx, .1 + gz
            if e.get("joy"): self.line([(x + t * .17, y, z - .05 + .15 * (1 - t * t)) for t in np.linspace(-1, 1, 9)], .052, m)
            elif bl > .6: self.line([(x + t * .15, y, z) for t in np.linspace(-1, 1, 5)], .04, m)
            else:
                h = .17 * (1 - bl * .7); o = super_box(.105, .03, h, .9, .9, m, (x, y, z)); 
                if sad: o.rotation_euler[1] = 0
                self.add(o)
                if sad: self.line([(x + t * .15, y, z + .27 - .06 * t * s) for t in np.linspace(-1, 1, 5)], .03, m)
        z = -.27 + gz * .4; x0 = gx * .5
        if open_ > .3: self.add(super_box(.17, .02, .09 + .04 * open_, 1, .9, m, (x0, y, z)))
        elif purse: self.add(super_box(.06, .02, .06, 1, 1, m, (x0, y, z)))
        else: k = .085 * smile - .1 * sad; self.line([(x0 + t * .17, y, z - k * (1 - t * t) + k * .4) for t in np.linspace(-1, 1, 9)], .034, m)

class Cat(Creature):
    eye = (.36, -.70, .1); er = .215
    def __init__(self):
        super().__init__(); O, D, W, P = col("#d9762b"), col("#8a3f12"), col("#fff3e4"), col("#e9a08f"); base = mat("skin", "#e6b48a", rough=.8)
        hd = self.head(blob([(0, .05, 0, .92, .82, .8), (-.42, -.35, -.22, .42, .4, .4), (.42, -.35, -.22, .42, .4, .4), (-.15, -.74, -.27, .22, .2, .175), (.15, -.74, -.27, .22, .2, .175), (0, -.68, -.42, .2, .2, .14), (0, -.6, -.05, .16, .22, .24)], base))
        def tint(p):
            x, y, z = p.T; c = np.tile(O, (len(p), 1)); st = (np.sin(np.abs(x) * 17 + 1.2) > .35) & (z > .42) & (np.abs(x) < .42) | ((np.sin(z * 15 + np.abs(x) * 3) > .45) & (np.abs(x) > .58) & (z < .35)) | ((np.sin(y * 13) > .4) & (z > .3) & (y > -.1)); c[st] = D
            w = ((np.abs(x) / .36) ** 2 + ((z + .36) / .27) ** 2 < 1) & (y < -.3); c[w] = W; ew = (((np.abs(x) - .36) / .27) ** 2 + ((z - .1) / .3) ** 2 < 1) & (y < -.3); c[ew & ~w] = c[ew & ~w] * .35 + W * .65; return c
        def comb(p): return np.stack([p[:, 0] * 1.1, np.full(len(p), .75), (p[:, 2] + .1) * .9 - .25], 1)
        short = lambda p: np.where((p[:, 1] < -.55) & (np.abs(p[:, 0]) < .34), .055, np.where(np.abs(p[:, 0]) > .7, .2, .13))
        near = lambda p: (((np.abs(p[:, 0]) - self.eye[0]) ** 2 + (p[:, 2] - self.eye[2]) ** 2) < (self.er * .9) ** 2) & (p[:, 1] < 0)
        self.fur(hd, 9000, short, comb, tint, skip=near, kids=7, spread=.02)
        for s in (-1, 1):
            V, F = [], []; n = 12
            for i in range(n + 1):
                for j in range(n + 1):
                    u, v = i / n, j / n * 2 - 1; w = (1 - u) ** .85; V.append((s * (.56 + .1 * u) + v * .3 * w, -.05 + .10 * v * v * w - .02 - .12 * (1 - v * v) * w * -1, .56 + .72 * u))
            for i in range(n):
                for j in range(n): F.append((i * (n + 1) + j, i * (n + 1) + j + 1, (i + 1) * (n + 1) + j + 1, (i + 1) * (n + 1) + j))
            e = self.head(newmesh("ear", V, F, mat("ear", "#d98d7b", rough=.7, sss=.5))); so = e.modifiers.new("t", "SOLIDIFY"); so.thickness = .05; c = np.array(V); 
            bk = np.array([[p[0], p[1] + .045, p[2]] for p in V]); e2 = self.head(newmesh("earb", bk, [f[::-1] for f in F], base)); self.fur(e2, 700, lambda p: np.full(len(p), .11), lambda p: np.tile([s * .1, .1, 1.], (len(p), 1)), lambda p: np.tile(O * .9, (len(p), 1)), kids=8, name="earfur")
            rim = self.head(newmesh("earr", V, F, base)); rim.hide_render = True; self.fur(rim, 260, lambda p: np.full(len(p), .2), lambda p: np.tile([-s * .7, -.5, .5], (len(p), 1)), lambda p: np.tile(W, (len(p), 1)), kids=5, name="tuft", skip=lambda p: np.abs(p[:, 0] - s * .6) < .1)
        bd = blob([(0, .15, -1.55, .8, .55, .8), (0, 0, -1.15, .58, .45, .45)], base); self.fur(bd, 3000, lambda p: np.full(len(p), .17), lambda p: np.tile([0, -.1, -1.], (len(p), 1)), lambda p: np.where(((np.abs(p[:, 0]) < .3) & (p[:, 1] < 0))[:, None], W, O), bone=False)
        self.set_eyes("#5fae52", .93, "#e3a56c"); self.nose = mat("nose", "#c9606e", rough=.3, coat=.5, sss=.4); self.ln = mat("ln", "#3a1c12", rough=.6); self.dark = mat("in", "#4a1218", rough=.6); self.tg = mat("tg", "#e0797f", rough=.3, sss=.5)
        self.head(blob([(0, -.95, -.13, .085, .05, .05), (0, -.95, -.17, .04, .05, .05)], self.nose, .012, 4))
        wh = mat("wh", "#ffffff", rough=.4)
        for s in (-1, 1):
            for i, dz in enumerate((.1, 0, -.1)): self.head(tube([(s * .24, -.88, -.26 + dz * .4), (s * .62, -.92, -.24 + dz * 1.1), (s * 1.08, -.78, -.28 + dz * 2)], .0085, wh, cyclic=False, radii=[1, .8, .2]))
    def face(self, smile, open_, sad, purse, e):
        y = -.975; k = .05 + .05 * smile - .11 * sad
        if open_ > .3:
            o = blob([(0, -.86, -.43 - .05 * open_, .15, .11, .1 + .05 * open_)], self.dark, .02, 2); self.add(o); self.add(blob([(0, -.93, -.49 - .06 * open_, .09, .06, .05)], self.tg, .015, 2))
        self.line([(0, y, -.2), (0, y, -.25), (0, y + .005, -.3)], .012, self.ln)
        for s in (-1, 1): self.line([(0, y, -.3), (s * .07, y, -.3 - k * .75), (s * .15, y + .02, -.3 - k * .6), (s * .22, y + .08, -.3 + (k - .05) * .9)], .013, self.ln)

class Panda(Creature):
    eye = (.33, -.76, .06); er = .165
    def __init__(self):
        super().__init__(); W, B = col("#f6f2ea"), col("#16161a"); base = mat("skin", "#b9b4ab", rough=.8); dark = mat("skin2", "#121216", rough=.8)
        hd = self.head(blob([(0, .05, 0, .96, .84, .82), (-.45, -.3, -.25, .42, .42, .4), (.45, -.3, -.25, .42, .42, .4), (0, -.72, -.27, .3, .24, .2), (0, -.6, -.02, .2, .22, .26)], base))
        patch = lambda x, z: (((np.abs(x) - .355) * .82 + (z - .02) * .57) / .2) ** 2 + ((-(np.abs(x) - .355) * .57 + (z - .02) * .82) / .3) ** 2 < 1
        def patch2(p): x, z = np.abs(p[:, 0]) - .36, p[:, 2] - .0; u, v = x * .78 - z * -.62, -x * .62 + z * .78; return ((u / .215) ** 2 + (v / .3) ** 2 < 1) & (p[:, 1] < 0)
        def patch3(p): x, z = np.abs(p[:, 0]) - .37, p[:, 2] + .01; a = math.radians(38); u, v = x * math.cos(a) + z * math.sin(a), -x * math.sin(a) + z * math.cos(a); return ((u / .21) ** 2 + (v / .3) ** 2 < 1) & (p[:, 1] < 0)
        tint = lambda p: np.where(patch3(p)[:, None], B, W); comb = lambda p: np.stack([p[:, 0] * 1.1, np.full(len(p), .75), (p[:, 2] + .1) * .9 - .25], 1)
        near = lambda p: (((np.abs(p[:, 0]) - self.eye[0]) ** 2 + (p[:, 2] - self.eye[2]) ** 2) < (self.er * .85) ** 2) & (p[:, 1] < 0)
        self.fur(hd, 8500, lambda p: np.where((p[:, 1] < -.6) & (np.abs(p[:, 0]) < .3), .06, np.where(np.abs(p[:, 0]) > .7, .19, .13)), comb, tint, skip=near, kids=7, spread=.02)
        for s in (-1, 1):
            e = self.head(blob([(s * .68, .12, .72, .27, .16, .27)], dark)); self.fur(e, 1300, lambda p: np.full(len(p), .12), lambda p: np.stack([p[:, 0] - s * .68, np.full(len(p), .1), p[:, 2] - .6], 1), lambda p: np.tile(B, (len(p), 1)))
        bd = blob([(0, .15, -1.55, .88, .58, .8), (0, 0, -1.15, .66, .46, .42)], dark); self.fur(bd, 3000, lambda p: np.full(len(p), .16), lambda p: np.tile([0, -.1, -1.], (len(p), 1)), lambda p: np.tile(B, (len(p), 1)), bone=False)
        self.set_eyes("#4a2f1c", .93, "#1b1b20"); self.ln = mat("ln", "#141214", rough=.6); self.dark = mat("in", "#4a1218", rough=.6); self.tg = mat("tg", "#e0797f", rough=.3, sss=.5)
        self.head(blob([(0, -.965, -.17, .125, .07, .075)], mat("nose", "#141317", rough=.22, coat=1, bump=.2, bump_scale=40), .014, 3))
    def face(self, smile, open_, sad, purse, e):
        y = -1.0; k = .05 + .05 * smile - .11 * sad
        if open_ > .3: self.add(blob([(0, -.86, -.45 - .05 * open_, .16, .12, .1 + .05 * open_)], self.dark, .02, 2)); self.add(blob([(0, -.94, -.51 - .06 * open_, .095, .06, .05)], self.tg, .015, 2))
        self.line([(0, y, -.22), (0, y, -.27), (0, y + .005, -.32)], .013, self.ln)
        for s in (-1, 1): self.line([(0, y + .005, -.32), (s * .07, y + .01, -.32 - k * .75), (s * .15, y + .04, -.32 - k * .6), (s * .22, y + .11, -.32 + (k - .05) * .9)], .015, self.ln)

class Dino(Creature):
    eye = (.43, -.6, .3); er = .25
    def __init__(self):
        super().__init__(); g = mat("scales", "#4da656", rough=.42, sss=.35, coat=.15); nt = g.node_tree; N = nt.nodes; L = nt.links; b = N["Principled BSDF"]
        v = N.new("ShaderNodeTexVoronoi"); v.inputs["Scale"].default_value = 13; bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .45; bp.inputs["Distance"].default_value = .03; bp.invert = True; L.new(v.outputs["Distance"], bp.inputs["Height"]); L.new(bp.outputs[0], b.inputs["Normal"])
        # darker on top, light belly under the jaw
        ge = N.new("ShaderNodeNewGeometry"); tc = N.new("ShaderNodeTexCoord"); sp = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sp.inputs[0]); r = N.new("ShaderNodeValToRGB"); mp = N.new("ShaderNodeMapRange"); mp.inputs[1].default_value = -.9; mp.inputs[2].default_value = .9; L.new(sp.outputs[2], mp.inputs[0]); L.new(mp.outputs[0], r.inputs[0])
        cr = r.color_ramp; cr.elements[0].position = .16; cr.elements[0].color = rgb("#cfe59a"); cr.elements[1].position = 1; cr.elements[1].color = rgb("#23703a"); e = cr.elements.new(.36); e.color = rgb("#6cc06a"); e = cr.elements.new(.6); e.color = rgb("#46a552"); L.new(r.outputs[0], b.inputs["Base Color"])
        self.head(blob([(0, .1, .12, .82, .78, .74), (0, -.48, -.22, .74, .62, .42), (-.43, -.42, .36, .33, .34, .34), (.43, -.42, .36, .33, .34, .34), (-.3, -.86, -.12, .2, .16, .14), (.3, -.86, -.12, .2, .16, .14)], g, .03, 10))
        hn = mat("spike", "#e59a3c", rough=.4, sss=.4)
        for i, (y, z, r_) in enumerate(((-.42, .82, .13), (-.1, .9, .18), (.28, .86, .2), (.6, .62, .18))): bpy.ops.mesh.primitive_cone_add(radius1=r_, radius2=.02, depth=r_ * 2.5, vertices=40, location=(0, y, z + r_ * .7), rotation=(math.radians(-14 - 14 * i), 0, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.scale[0] = .6; bv = o.modifiers.new("b", "BEVEL"); bv.width = .03; bv.segments = 3; o.data.materials.append(hn); self.head(o)
        nm = mat("nos", "#1d4a28", rough=.7)
        for s in (-1, 1): self.head(blob([(s * .2, -1.045, -.05, .045, .03, .03)], nm, .01, 2))
        blob([(0, .2, -1.6, .8, .55, .9), (0, .08, -1.0, .52, .42, .42)], g, .03, 8); be = mat("belly", "#d8eaa6", rough=.5, sss=.3); blob([(0, -.12, -1.55, .5, .36, .75)], be, .03, 5)
        self.set_eyes("#d98a1f", .78, "#3f9a4c"); self.ln = mat("ln", "#173d20", rough=.6); self.dark = mat("in", "#5a161c", rough=.6); self.tg = mat("tg", "#e0797f", rough=.3, sss=.5); self.tooth = mat("tooth", "#fffaf0", rough=.25, coat=.5)
        self.bv = None
    def face(self, smile, open_, sad, purse, e):
        hd = [c for c in self.bone.children if c.name.startswith("blob")][0]
        if self.bv is None: co, fs = data(hd); self.bv = BVHTree.FromPolygons([tuple(p) for p in co], fs)
        def on(x, z, off=.004): h = self.bv.ray_cast(Vector((x, -3, z)), Vector((0, 1, 0))); return (x, (h[0].y if h[0] else -.8) - off, z)
        k = .12 * smile + .03 - .2 * sad; w = .5
        if open_ > .3:
            y = on(0, -.36)[1]; self.add(blob([(0, y + .06, -.38, .36, .13, .12 + .05 * open_)], self.dark, .025, 3)); self.add(blob([(0, y + .0, -.46, .22, .09, .06)], self.tg, .02, 3))
            for s in (-1, 1): bpy.ops.mesh.primitive_cone_add(radius1=.045, radius2=.008, depth=.11, location=(s * .2, y - .07, -.3), rotation=(math.pi, 0, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(self.tooth); self.add(o)
            return
        self.line([on(t * w, -.34 - k + k * 1.6 * t * t) for t in np.linspace(-1, 1, 15)], .017, self.ln)
        if not sad:
            t = .5
            for s in (-1, 1): p = on(s * t * w, -.34 - k + k * 1.6 * t * t); bpy.ops.mesh.primitive_cone_add(radius1=.036, radius2=.006, depth=.085, location=(p[0], p[1] - .012, p[2] - .035), rotation=(math.pi, 0, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(self.tooth); self.add(o)

class Ghost(Creature):
    pivot = np.array([0, .05, -1.1])
    def __init__(self):
        super().__init__(); m = mat("sheet", "#eceafc", rough=.5, sss=1, sheen=.5, emit="#b9b4f0", power=.18, sssr=(.6, .6, 1)); V, F = [], []; n, k = 120, 60
        for i in range(k + 1):
            u = i / k; z = 1.0 - 2.9 * u ** 1.02
            for j in range(n):
                a = 2 * math.pi * j / n; r = .82 * math.sqrt(max(0, 1 - max(0, (z - .15) / .85) ** 2)) * (1 + .14 * max(0, -z)); f = 1 + .085 * max(0, u - .3) * 1.4 * math.sin(a * 7 + 1.3 * math.sin(a * 2)); V.append((math.sin(a) * r * f, .05 - math.cos(a) * r * f * .92, z))
        for i in range(k):
            for j in range(n): F.append((i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n))
        self.sheet = self.head(newmesh("sheet", V, F, m)); self.sheet.modifiers.new("s", "SUBSURF").render_levels = 1
        for s in (-1, 1): a = self.head(blob([(s * .86, -.14, -.52, .2, .17, .16, s * -28), (s * .72, -.05, -.62, .24, .2, .2)], m, .03, 6))
        self.ink = mat("ink", "#17132e", rough=.06, coat=1); self.bl = mat("bl", "#f29ac0", rough=.6, sss=.5); self.dark = mat("in", "#3b1f55", rough=.5); self.tg = mat("tg", "#ef86a8", rough=.3, sss=.5); self.bv = BVHTree.FromPolygons([tuple(p) for p in V], F)
        b = self.bl.node_tree.nodes["Principled BSDF"]; b.inputs["Alpha"].default_value = .75
        for s in (-1, 1): p = self.on(s * .5, -.13); o = self.disc(p, .13, .085, .012, self.bl); self.head(o)
    def on(self, x, z): h = self.bv.ray_cast(Vector((x, -3, z)), Vector((0, 1, 0))); return h[0], h[1]
    def disc(self, p, rx, rz, d, m):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, location=p[0]); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.scale = (rx, d, rz); n = -p[1] if p[1].y > 0 else p[1]; o.rotation_euler = (0, 0, math.atan2(n.x, -n.y)); o.data.materials.append(m); return o
    def pose(self, yaw=0, pitch=0, roll=0, gx=0, gy=0, **e): self.g = (gx / 120, gy / 120); super().pose(yaw, pitch, roll, gx, gy, **e)
    def face(self, smile, open_, sad, purse, e):
        gx, gz = self.g; bl = e.get("blink", 0)
        for s in (-1, 1):
            x, z = s * .29 + gx, .16 + gz
            on = lambda X, Z: (lambda h: (h[0].x, h[0].y - .012, h[0].z))(self.on(X, Z))
            if e.get("joy"): self.line([on(x + t * .13, z - .04 + .11 * (1 - t * t)) for t in np.linspace(-1, 1, 9)], .028, self.ink)
            elif bl > .6: self.line([on(x + t * .11, z) for t in np.linspace(-1, 1, 7)], .022, self.ink)
            else: self.add(self.disc(self.on(x, z), .115, .165 * (1 - .6 * bl), .05, self.ink))
            if sad: self.line([on(x + t * .11, z + .25 - .06 * t * s) for t in np.linspace(-1, 1, 5)], .018, self.ink)
        x0, z = gx * .4, -.13 + gz * .3; on = lambda X, Z: (lambda h: (h[0].x, h[0].y - .01, h[0].z))(self.on(X, Z))
        if open_ > .3: self.add(self.disc(self.on(x0, z - .04), .13, .1 + .04 * open_, .035, self.dark)); self.add(self.disc(self.on(x0, z - .1), .075, .05, .05, self.tg))
        elif purse: self.add(self.disc(self.on(x0, z), .04, .045, .03, self.dark))
        else: k = .06 * smile + .015 - .1 * sad; self.line([on(x0 + t * .11, z - k * (1 - t * t)) for t in np.linspace(-1, 1, 9)], .018, self.ink)
WHO = dict(robot=Robot, cat=Cat, panda=Panda, dino=Dino, ghost=Ghost)
