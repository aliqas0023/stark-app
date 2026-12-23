import sys, time; sys.path.insert(0, ".")
from mh import *
import hair as H
SCALP = facelist("scalp_solid"); LIPS = facelist("lips_solid"); LIDS = facelist("eyelids_solid")
smooth01 = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def rot(yaw=0, pitch=0, roll=0):
    """Degrees. yaw + : its face to the right of the picture; pitch + : down; roll + : leans to the right of the picture."""
    return np.array(Matrix.Rotation(math.radians(roll), 3, "Y") @ Matrix.Rotation(math.radians(yaw), 3, "Z") @ Matrix.Rotation(math.radians(pitch), 3, "X"))

def lpy(h):
    hit = h.bvh.ray_cast(Vector((0, -3, -.6)), Vector((0, 1, 0))); return hit[0].y
class Human:
    def __init__(self, gender, child, race, tone, tweaks=None, eye=1.0, iris="#6b4226", iris_size=.5, lips="#b5645a", lip_mix=.55, blush="#d9705c", blush_mix=.35,
                 freckles=False, brow="#1b1512", brow_n=300, lash=.5, body_x=.62, neck_up=.24, seed=3):
        self.neck_up = neck_up
        self.rng = np.random.default_rng(seed)
        tw = {"eyes/l-eye-scale-incr": eye, "eyes/r-eye-scale-incr": eye}; tw.update(tweaks or {})
        self.v = body(gender, child, race, tweaks=tw); self.fr = frame(self.v)
        co = self.squash(to_bl(self.v, self.fr), body_x); self.body_x = body_x
        self.zn = float((self.fr["neck"][1] - self.fr["eye"]) * self.fr["scale"]) + neck_up; self.zj = float((self.fr["jaw"][1] - self.fr["eye"]) * self.fr["scale"])
        self.pivot = np.array([0, .05, (self.zn + self.zj) / 2])
        self.keep = [f for f in FACES if max(f) < 13380 and min(co[i][2] for i in f) > -3.0 and max(abs(co[i][0]) for i in f) < 1.55]
        self.co = co; self.bone = bpy.data.objects.new("bone", None); bpy.context.collection.objects.link(self.bone)
        self.skin = skin_mat(); self.ob, self.used = mesh("head", co, [f for f in self.keep if min(co[i][2] for i in f) > self.zn - .42 and max(abs(co[i][0]) for i in f) < .95], self.skin, subsurf=1)
        self.paint(tone, lips, lip_mix, blush, blush_mix, freckles)
        self.eyes = []; em = eye_mat(iris, iris_size)
        for s in "lr":
            e = co[idx(f"helper-{s}-eye")]; ctr = e.mean(0); r = float(np.linalg.norm(e - ctr, axis=1).mean()) * 1.02
            bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=1, location=ctr); o = bpy.context.object; o.scale = (r,) * 3; bpy.ops.object.shade_smooth()
            o.data.materials.append(em); o.parent = self.bone; self.eyes.append(o)
        self.eye_c = np.array(self.eyes[0].location)
        lm = mat("lash", "#120d0c", rough=.6); self.lash = []
        if lash:
            b = lm.node_tree.nodes["Principled BSDF"]; b.inputs["Alpha"].default_value = lash
            for s in "lr":
                g = set(idx(f"helper-{s}-eyelashes-2").tolist()); fs = [f for f in FACES if all(i in g for i in f)]
                if fs: self.lash.append(mesh("lash" + s, co, fs, lm, subsurf=0))
        w = mat("teeth", "#f3ece2", rough=.25, coat=.5); tm = mat("tongue", "#b14d4f", rough=.35, sss=.4)
        self.mouth = []
        for g, m in (("helper-upper-teeth", w), ("helper-lower-teeth", w), ("helper-tongue", tm)):
            gs = set(idx(g).tolist()); self.mouth.append(mesh(g, co, [f for f in FACES if all(i in gs for i in f)], m, subsurf=1))
        self.brows = None; self.brow_c = hair_mat(brow, .5, "brow"); self.brow_n = brow_n; self.plan_brows()
        self.bvh = self.make_bvh(co)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, location=(0, float(lpy(self)) + .40, -.6)); o = bpy.context.object; o.scale = (.24, .16, .15); o.data.materials.append(mat("throat", "#3a0f12", rough=.7)); o.parent = self.bone
    def squash(self, co, k):
        """A smaller body under the head, so the whole bust fits beside the words."""
        fr = self.fr; zn = (fr["neck"][1] - fr["eye"]) * fr["scale"]; w = 1 - smooth01(co[:, 2], zn - .55, zn + .12)
        c = co.copy(); c[:, 0] *= 1 - w * (1 - k); c[:, 1] = c[:, 1] * (1 - w * .22)
        zj = (fr["jaw"][1] - fr["eye"]) * fr["scale"]; c[:, 2] += self.neck_up * (1 - smooth01(co[:, 2] + .3 * np.minimum(0, co[:, 1] + .3), zn - .25, zj - .02)); return c
    def make_bvh(self, co): return BVHTree.FromPolygons([tuple(p) for p in co], self.keep)
    def paint(self, tone, lips, lip_mix, blush, blush_mix, freckles):
        co = self.co; n = len(co); base = np.array(rgb(tone)[:3]); C = np.tile(base, (n, 1)); ec = np.concatenate([co[idx("helper-l-eye")], co[idx("helper-r-eye")]])
        ex = abs(co[idx("helper-l-eye")].mean(0)[0]); front = co[:, 1] < -.1
        def blob(x, z, rx, rz): return np.exp(-(((np.abs(co[:, 0]) - x) / rx) ** 2 + ((co[:, 2] - z) / rz) ** 2)) * front
        b = np.array(rgb(blush)[:3]); m = blush_mix * np.clip(blob(ex * 1.35, -.42, .26, .2) + .55 * blob(0, -.38, .13, .14) + .3 * blob(0, -1.02, .2, .12), 0, 1); C = C * (1 - m[:, None]) + b * m[:, None]
        ears = smooth01(np.abs(co[:, 0]), .8, .95) * (co[:, 2] < .4) * (co[:, 2] > -.8) * .3; C = C * (1 - ears[:, None]) + b * ears[:, None]
        lid = np.zeros(n); lip = np.zeros(n); cnt = np.zeros(n)
        for i, f in enumerate(FACES):
            for j in f:
                cnt[j] += 1
                if i in LIPS: lip[j] += 1
                if i in LIDS: lid[j] += 1
        lip = (lip / np.maximum(cnt, 1)) * lip_mix; lc = np.array(rgb(lips)[:3]); C = C * (1 - lip[:, None]) + lc * lip[:, None]
        c = self.ob.data.color_attributes.new("Tone", "FLOAT_COLOR", "POINT"); A = np.ones((len(self.used), 4), "f4"); A[:, :3] = C[self.used]; c.data.foreach_set("color", A.reshape(-1))
        if freckles:
            nt = self.skin.node_tree; N = nt.nodes; L = nt.links; b = N["Principled BSDF"]; src = b.inputs["Base Color"].links[0].from_socket
            tc = N.new("ShaderNodeTexCoord"); vo = N.new("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = 15; L.new(tc.outputs["Object"], vo.inputs["Vector"])
            r = N.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .16; r.color_ramp.elements[0].color = (1, 1, 1, 1); r.color_ramp.elements[1].position = .27; r.color_ramp.elements[1].color = (0, 0, 0, 1); L.new(vo.outputs["Distance"], r.inputs[0])
            fa = self.ob.data.color_attributes.new("Freck", "FLOAT_COLOR", "POINT"); w = np.clip(blob(ex * 1.05, -.36, .3, .13) + blob(0, -.3, .14, .1), 0, 1) * .62; F = np.ones((len(self.used), 4), "f4"); F[:, :3] = w[self.used][:, None]; fa.data.foreach_set("color", F.reshape(-1))
            va = N.new("ShaderNodeVertexColor"); va.layer_name = "Freck"; mu = N.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; L.new(r.outputs[0], mu.inputs[0]); L.new(va.outputs[0], mu.inputs[1])
            mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; L.new(mu.outputs[0], mx.inputs[0]); L.new(src, mx.inputs[6]); mx.inputs[7].default_value = rgb("#8a4a2c"); L.new(mx.outputs[2], b.inputs["Base Color"])
    def plan_brows(self, thick=.03, lo=.03, arch=.045):
        """Brow hairs are tied to the skin, so they move with every look on the face."""
        co = self.co; tri = H.tris(self.keep); bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(int(a) for a in t) for t in tri]); ex, ez = abs(self.eye_c[0]), self.eye_c[2]
        r = float(self.eyes[0].scale[0]); rng = np.random.default_rng(5); self.bk, self.bb, self.bd = [], [], []; self.tri = tri
        for sgn in (-1, 1):
            for _ in range(self.brow_n):
                t = rng.random() ** .9; x = ex - r * .95 + t * (r * 2.25); half = thick * (1 - .62 * t) * min(1, .55 + t * 3)
                z = ez + r * 1.42 + arch * math.sin(min(1, t * 1.25) * math.pi * .72) - .05 * max(0, t - .7) / .3 + rng.uniform(-1, 1) * half
                hit = bvh.ray_cast(Vector((sgn * x, -3, z)), Vector((0, 1, 0)))
                if hit[0] is None: continue
                p = np.array(hit[0]); a, b, c = co[tri[hit[2]]]; M = np.stack([a, b, c], 1); w = np.linalg.lstsq(np.vstack([M, np.ones(3)]), np.append(p, 1), rcond=None)[0]
                self.bk.append(hit[2]); self.bb.append(w); up = (1 - t) * .9 - .25
                self.bd.append([sgn * 1, .18, up + rng.uniform(-.2, .2)])
        self.bk, self.bb, self.bd = np.array(self.bk), np.array(self.bb), np.array(self.bd)
    def pose(self, yaw=0, pitch=0, roll=0, gx=0, gy=0, **ex):
        """gx, gy: where the eyes go on top of the head's turn (degrees, right and up of the picture)."""
        d = expr(**ex) if ex else 0; c = self.squash(to_bl(self.v + d, self.fr), self.body_x); R = rot(yaw, pitch, roll)
        w = smooth01(c[:, 2] - .35 * np.maximum(0, c[:, 1]) * 0, self.zn - .1, self.zj + .12)[:, None]; turned = (c - self.pivot) @ R.T + self.pivot
        full = c * (1 - w) + turned * w
        def put(o, used, src): o.data.vertices.foreach_set("co", src[used].reshape(-1).astype("f4")); o.data.update()
        put(self.ob, self.used, full)
        for o, u in self.lash + self.mouth: put(o, u, turned)
        self.bone.matrix_world = Matrix.Translation(Vector(self.pivot)) @ Matrix([list(r) for r in R]).to_4x4() @ Matrix.Translation(-Vector(self.pivot))
        shut = ex.get("blink", 0) > .5
        for o in self.eyes:
            r0 = o.get("r0") or o.scale[0]; o["r0"] = r0; o.scale = (r0 * (.84 if shut else 1),) * 3
        for o in self.eyes: o.rotation_euler = Matrix([list(r) for r in rot(gx, -gy)]).to_euler()
        if self.brows: bpy.data.objects.remove(self.brows)
        roots = H.at(c, self.tri, self.bk, self.bb); dirs = self.bd / np.linalg.norm(self.bd, axis=1)[:, None]; s = np.linspace(0, 1, 5)[None, :, None]
        C = roots[:, None] + dirs[:, None] * s * .085 + np.array([0, -.014, 0]) * np.sin(s * 3) ; C[:, 0, 1] += .01
        self.brows = H.curves("brow", C, .0052, self.brow_c, self.bone)
    # ---------- hair ----------
    def scalp(self, n, hairline, weight=None):
        fs = [f for i, f in enumerate(FACES) if i in SCALP and max(f) < 13380]; tri = H.tris(fs); w = lambda c: np.array([1.0 if hairline(*p) else 0.0 for p in c])
        k, b = H.sample(self.co, tri, n, self.rng, w); p = H.at(self.co, tri, k, b); no = np.array([list(self.bvh.find_nearest(q)[1]) for q in p]); return p, no
    def cloth(self, color, neckline, out=.05, rough=.85, bump=.35, top_front=0.0, lower=-3.0, sheen=.3, name="cloth"):
        """Clothes cut from the body itself: everything under the neckline, moved out a little."""
        co = self.co; fs = [f for f in self.keep if all(neckline(*co[i]) for i in f)]; used = sorted({i for f in fs for i in f}); nrm = np.zeros_like(co)
        for f in self.keep:
            a, b, c = co[f[0]], co[f[1]], co[f[2]]; q = np.cross(b - a, c - a)
            for i in f: nrm[i] += q
        nrm /= np.linalg.norm(nrm, axis=1)[:, None] + 1e-9; c2 = co + nrm * out
        for _ in range(10):   # cloth is smoother than the body under it
            s = np.zeros_like(co); k = np.zeros(len(co))
            for f in fs:
                m = c2[f].mean(0)
                for i in f: s[i] += m; k[i] += 1
            u = k > 0; c2[u] = c2[u] * .5 + s[u] / k[u][:, None] * .5
        m = mat(name, color, rough=rough, sheen=sheen, bump=bump, bump_scale=9); o, _ = mesh(name, c2, fs, m, subsurf=2); so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = .045; so.offset = 1; o.modifiers.move(1, 0); return o
def collar(h, m, z=lambda a: 0, r=.05, out=.03, n=40, flat=1.0, name="collar"):
    """A ring around the neck that follows it."""
    pts = []
    for i in range(n):
        a = i / n * 2 * math.pi; d = Vector((math.sin(a), -math.cos(a), 0)); zz = h.zn + z(a); c = Vector((0, .06, zz)); hit = h.bvh.ray_cast(c + d * 2.5, -d)
        rad = (hit[0] - c).length if hit[0] else .5; pts.append(rad)
    pts = np.array(pts)
    for _ in range(4): pts = (np.roll(pts, 1) + 2 * pts + np.roll(pts, -1)) / 4
    P = [(math.sin(i / n * 6.2832) * (pts[i] + out), .06 - math.cos(i / n * 6.2832) * (pts[i] + out), h.zn + z(i / n * 6.2832)) for i in range(n)]
    return tube(P, r, m, name=name)
def tube(points, radius, m, cyclic=True, name="tube", res=10, radii=None):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = radius; cu.bevel_resolution = res; cu.resolution_u = 8; cu.use_fill_caps = True
    sp = cu.splines.new("NURBS"); sp.points.add(len(points) - 1)
    for i, p in enumerate(points): sp.points[i].co = (*p, 1); sp.points[i].radius = radii[i] if radii is not None else 1
    sp.use_cyclic_u = cyclic; sp.use_endpoint_u = not cyclic; sp.order_u = 4; cu.materials.append(m); o = bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(o); return o
