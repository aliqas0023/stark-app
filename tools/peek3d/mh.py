"""Heads for Stark's little characters, built on MakeHuman's CC0 base mesh (3D geometry only; hair, skin, eyes and clothes are ours)."""
import gzip, json, math, random
import numpy as np
import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
D = "mpfb2/src/mpfb/data/"
GROUPS = json.load(open(D + "mesh_metadata/basemesh_vertex_groups.json"))

def _load():
    v, f = [], []
    for l in open(D + "3dobjs/base.obj"):
        p = l.split()
        if not p: continue
        if p[0] == "v": v.append([float(x) for x in p[1:4]])
        elif p[0] == "f": f.append([int(x.split("/")[0]) - 1 for x in p[1:]])
    return np.array(v), f
BASE, FACES = _load()
_cache = {}
def target(name):
    if name not in _cache:
        d = np.zeros_like(BASE)
        for l in gzip.open(D + "targets/" + name + ".target.gz", "rt"):
            p = l.split()
            if len(p) == 4 and p[0].isdigit(): d[int(p[0])] = [float(x) for x in p[1:]]
        _cache[name] = d
    return _cache[name]
def idx(group):
    out = []
    for a, b in GROUPS[group]: out += range(a, b + 1)
    return np.array(out)
def facelist(name): return set(int(k) for k in json.load(gzip.open(D + f"uv_layers/{name}.json.gz")))

def body(gender="male", child=.5, race=None, weight=0, tweaks=None):
    """child: 1 is ten years old, 0 is a young adult."""
    race = race or {"caucasian": 1}
    v = BASE.copy()
    for age, w in (("child", child), ("young", 1 - child)):
        if not w: continue
        for r, rw in race.items(): v += w * rw * target(f"macrodetails/{r}-{gender}-{age}")
        v += w * target(f"macrodetails/universal-{gender}-{age}-averagemuscle-averageweight") * (1 - max(0, weight))
        if weight > 0: v += w * weight * target(f"macrodetails/universal-{gender}-{age}-averagemuscle-maxweight")
    for k, w in (tweaks or {}).items(): v += w * target(k)
    return v

U = "expression/units/caucasian/"
def expr(**kw):
    d = np.zeros_like(BASE)
    for k, w in kw.items():
        k = k.replace("_", "-")
        if k == "blink": parts = {"eye-left-closure": w, "eye-right-closure": w}
        elif k == "wide": parts = {"eye-left-opened-up": w, "eye-right-opened-up": w}
        elif k == "squint": parts = {"eye-left-slit": w, "eye-right-slit": w}
        elif k == "brows-up": parts = {"eyebrows-left-up": w, "eyebrows-right-up": w}
        elif k == "brows-inner": parts = {"eyebrows-left-inner-up": w, "eyebrows-right-inner-up": w}
        elif k == "brows-down": parts = {"eyebrows-left-down": w, "eyebrows-right-down": w}
        else: parts = {k: w}
        for n, x in parts.items(): d += x * target(U + n)
    return d

def frame(v):
    """Where the head is and how big: the middle between the ears' height, and half the head's height."""
    head = v[:13380]
    top = head[:, 1].max()
    eyes = v[np.concatenate([idx("helper-l-eye"), idx("helper-r-eye")])]
    ey = eyes[:, 1].mean()
    chin_zone = head[(np.abs(head[:, 0]) < .12) & (head[:, 1] < ey) & (head[:, 1] > ey - 1.6) & (head[:, 2] > eyes[:, 2].mean() - .35)]
    # the chin: the lowest point at the front before the neck goes back
    neck = v[idx("joint-neck")].mean(0); hd = v[idx("joint-head")].mean(0); jaw = v[idx("joint-jaw")].mean(0)
    half = (top - ey) * 1.0
    return dict(top=top, eye=ey, scale=1 / half, centre=np.array([0, ey, hd[2]]), neck=neck, head=hd, jaw=jaw)

def to_bl(v, fr):
    p = (v - fr["centre"]) * fr["scale"]
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)

def mesh(name, co, faces, mat, smooth=True, subsurf=1):
    used = sorted({i for f in faces for i in f}); m = {o: n for n, o in enumerate(used)}
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(co[i]) for i in used], [], [[m[i] for i in f] for f in faces]); me.update()
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if mat: me.materials.append(mat)
    if subsurf:
        s = ob.modifiers.new("s", "SUBSURF"); s.levels = 0; s.render_levels = subsurf
    ob["used"] = used
    return ob, np.array(used)

# ---------- materials ----------
def rgb(h, a=1):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c) + (a,)
def mat(name, color="#808080", rough=.5, metal=0, sss=0, coat=0, sheen=0, emit=None, power=1, trans=0, ior=1.45, bump=0, bump_scale=60, sssr=(1, .3, .15)):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgb(color); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    b.inputs["IOR"].default_value = ior; b.inputs["Transmission Weight"].default_value = trans
    b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = .08
    if sheen: b.inputs["Sheen Weight"].default_value = sheen
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss; b.inputs["Subsurface Radius"].default_value = sssr; b.inputs["Subsurface Scale"].default_value = .028
    if emit: b.inputs["Emission Color"].default_value = rgb(emit); b.inputs["Emission Strength"].default_value = power
    if bump:
        n = m.node_tree.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = bump_scale; n.inputs["Detail"].default_value = 4
        bp = m.node_tree.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = .02
        m.node_tree.links.new(n.outputs["Fac"], bp.inputs["Height"]); m.node_tree.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m
def skin_mat(name="skin"):
    m = mat(name, "#ffffff", rough=.46, sss=1.0, bump=.12, bump_scale=38, sssr=(.62, .34, .24))
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Specular IOR Level"].default_value = .4
    a = m.node_tree.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Tone"
    m.node_tree.links.new(a.outputs["Color"], b.inputs["Base Color"])
    return m
def eye_mat(iris="#6b4226", size=.5):
    m = mat("eye", "#f4efec", rough=.05, sss=.1); m.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .3; nt = m.node_tree; N = nt.nodes; L = nt.links; b = N["Principled BSDF"]
    tc = N.new("ShaderNodeTexCoord"); sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sep.inputs[0])
    # angle from the pupil: length of (x, z) where the ball looks along -y; behind is all white
    comb = N.new("ShaderNodeCombineXYZ"); L.new(sep.outputs[0], comb.inputs[0]); L.new(sep.outputs[2], comb.inputs[1])
    ln = N.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(comb.outputs[0], ln.inputs[0])
    front = N.new("ShaderNodeMath"); front.operation = "GREATER_THAN"; L.new(sep.outputs[1], front.inputs[0]); front.inputs[1].default_value = 0
    add = N.new("ShaderNodeMath"); L.new(ln.outputs["Value"], add.inputs[0]); L.new(front.outputs[0], add.inputs[1])
    ang = N.new("ShaderNodeMath"); ang.operation = "ARCTAN2"; L.new(sep.outputs[0], ang.inputs[0]); L.new(sep.outputs[2], ang.inputs[1])
    nz = N.new("ShaderNodeTexNoise"); nz.noise_dimensions = "2D"; nz.inputs["Scale"].default_value = 7
    c2 = N.new("ShaderNodeCombineXYZ"); L.new(ang.outputs[0], c2.inputs[0]); c2.inputs[1].default_value = 0; L.new(c2.outputs[0], nz.inputs["Vector"])
    r = N.new("ShaderNodeValToRGB"); L.new(add.outputs[0], r.inputs[0]); cr = r.color_ramp
    ir = rgb(iris); dark = tuple(x * .18 for x in ir[:3]) + (1,); light = tuple(min(1, x * 1.9 + .02) for x in ir[:3]) + (1,)
    cr.elements[0].position = 0; cr.elements[0].color = (.002, .002, .003, 1)
    cr.elements[1].position = size * .44; cr.elements[1].color = (.002, .002, .003, 1)
    for p, c in ((size * .49, light), (size * .74, ir), (size * .93, dark), (size * 1.03, rgb("#e9e2df")), (.95, rgb("#efe4e1"))):
        e = cr.elements.new(p); e.color = c
    mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs[0].default_value = .45
    L.new(r.outputs[0], mul.inputs[6]); 
    nr = N.new("ShaderNodeValToRGB"); L.new(nz.outputs["Fac"], nr.inputs[0]); nr.color_ramp.elements[0].position = .35; nr.color_ramp.elements[1].position = .65; nr.color_ramp.elements[0].color = (.35, .35, .35, 1)
    # the streaks only in the coloured ring
    ring = N.new("ShaderNodeMath"); ring.operation = "LESS_THAN"; L.new(add.outputs[0], ring.inputs[0]); ring.inputs[1].default_value = size
    f = N.new("ShaderNodeMath"); f.operation = "MULTIPLY"; L.new(ring.outputs[0], f.inputs[0]); f.inputs[1].default_value = .55; L.new(f.outputs[0], mul.inputs[0])
    L.new(nr.outputs[0], mul.inputs[7]); L.new(mul.outputs[2], b.inputs["Base Color"])
    return m
def hair_mat(color="#1b1512", rough=.32, name="hair", rnd=.25):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial"); h = nt.nodes.new("ShaderNodeBsdfHairPrincipled"); h.parametrization = "COLOR"
    h.inputs["Color"].default_value = rgb(color); h.inputs["Roughness"].default_value = rough; h.inputs["Radial Roughness"].default_value = .45
    h.inputs["Random Roughness"].default_value = .2; h.inputs["Random"].default_value = 0
    info = nt.nodes.new("ShaderNodeHairInfo"); nt.links.new(info.outputs["Random"], h.inputs["Random"])
    nt.links.new(h.outputs[0], o.inputs[0]); return m

# ---------- the scene ----------
def scene(res=264, samples=64):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.use_adaptive_sampling = True
    s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 12; s.render.film_transparent = True; s.render.resolution_x = s.render.resolution_y = res
    s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"; s.view_settings.exposure = .35
    s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGBA"
    s.render.use_persistent_data = True
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = rgb("#9db7cf"); w.node_tree.nodes["Background"].inputs[1].default_value = .55
    def area(loc, size, power, color, look=(0, 0, 0)):
        l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = rgb(color)[:3]
        o = bpy.data.objects.new("a", l); bpy.context.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
    area((-2.6, -4.2, 3.2), 2.2, 330, "#fff1e0"); area((3.4, -3.2, .8), 3, 110, "#cfe6ff"); area((2.2, 3.2, 2.8), 1.8, 420, "#8fe9f5"); area((-3, 2.6, 1.5), 1.6, 160, "#bfeaff")
    k = area((-1.5, -6, 2.6), .7, 260, "#ffffff"); k.visible_diffuse = False   # only the spark in the eyes
    return s
def camera(x=0, z=-.35, width=3.6, dist=11):
    c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); bpy.context.collection.objects.link(o)
    o.location = (x, -dist, z); o.rotation_euler = (math.pi / 2, 0, 0); c.sensor_width = 36; c.lens = 36 * dist / width; bpy.context.scene.camera = o
    return o
def render(path):
    s = bpy.context.scene; s.render.filepath = path; bpy.ops.render.render(write_still=True)
