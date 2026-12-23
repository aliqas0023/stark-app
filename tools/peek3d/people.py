from human import *
def base_neck(h, dip=.1): return lambda x, y, z: z < h.zn + .02 + .22 * max(0, y) - dip * (y < -.2)
def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
def ring(h, dip=.08): return lambda a: .03 + .10 * (1 - math.cos(a)) / 2 - dip * max(0, math.cos(a))
SHORT = {"neck/neck-scale-vert-decr": .5}

def boy():
    h = Human("male", .9, {"caucasian": .8, "african": .1, "asian": .1}, "#c48a63", eye=3.5, iris="#5a3620", iris_size=.6, lash=0, body_x=.56, brow="#17110f", lip_mix=.3,
              tweaks={**SHORT, "head/head-round": .5})
    c = h.cloth("#14788f", base_neck(h), out=.07); collar(h, mat("rib", "#0f5f73", rough=.9, bump=.5, bump_scale=30), ring(h), .062, .05)
    hood = mat("hood", "#14788f", rough=.85, sheen=.3, bump=.35, bump_scale=9)
    tube([(math.sin(a) * (.62 - .1 * abs(math.cos(a))), .16 - math.cos(a) * .5, h.zn - .06 + .16 * (1 - math.cos(a)) / 2 - .16 * max(0, math.cos(a))) for a in np.linspace(.35, 6.283 - .35, 26)], .13, hood, cyclic=False)
    for x in (-.17, .17): tube([(x, -.42, h.zn - .2), (x * 1.05, -.52, h.zn - .4), (x * 1.1, -.55, h.zn - .7)], .022, mat("cord", "#f0f6f8", rough=.8), cyclic=False)
    p, n = h.scalp(1700, lambda x, y, z: not (y < -.45 and z < .5 + .1 * abs(x)) and not (abs(x) > .6 and y < -.1 and z < .12))
    def comb(q, r, t):
        return unit(np.stack([r[:, 0] * .7 + .22, np.where(r[:, 2] > .55, -.9, .35), np.where(r[:, 2] > .55, .2, -.7)], 1))
    L = np.where(p[:, 2] > .55, .46, np.where(p[:, 1] > .2, .28, .24)); lift = np.where(p[:, 2] > .55, .1, .04)
    P = H.smooth(H.grow(p, n, h.bvh, comb, L, 14, lift, .62, h.rng)); P = H.curl(P, .035, 1.3, h.rng)
    H.curves("hair", H.children(P, 20, .03, h.rng, .7, .004), .0058, hair_mat("#1c1513", .3), h.bone); return h

def girl():
    h = Human("female", .85, {"caucasian": .8, "asian": .1, "african": .1}, "#d2a07a", eye=3.6, iris="#4f7a3c", iris_size=.6, lash=.95, body_x=.54, brow="#2b1a14", lips="#b84f58", lip_mix=.42, blush_mix=.45,
              tweaks={**SHORT, "head/head-round": .4})
    h.cloth("#7a4bbf", base_neck(h), out=.07); collar(h, mat("rib", "#6a3fae", rough=.9, bump=.5, bump_scale=30), ring(h), .06, .05)
    p, n = h.scalp(1500, lambda x, y, z: not (y < -.45 and z < .5 + .05 * abs(x)) and not (abs(x) > .6 and y < -.25 and z < .1))
    part = -.16
    def comb(q, r, t):
        side = np.where(r[:, 0] > part, 1., -1.); top = np.clip((q[:, 2] - .15) / .6, 0, 1); front = (q[:, 1] < .05) * (q[:, 2] > -.4)
        return unit(np.stack([side * (.02 + 1.25 * top), .5 * front * (.35 + top), -.3 - 1.5 * (1 - top)], 1))
    def keep(q, r):
        side = np.where(r[:, 0] > part, 1., -1.); z = q[:, 2]; need = np.where(z > .2, .5 + .2 * np.clip((.62 - z) / .42, 0, 1), .7) * np.clip((.72 - z) / .2, 0, 1); near = (q[:, 1] < -.18) & (z < .72) & (np.abs(q[:, 0]) < need)
        q[near, 0] = side[near] * need[near]; lim = .1 * np.abs(np.sin(r[:, 1] * 40 + r[:, 2] * 25)) + .1 + .66 * np.sqrt(1 - np.clip((z - .15) / .98, 0, .985) ** 2); q[:, 0] = np.clip(q[:, 0], -lim, lim); low = (q[:, 1] < -.3) & (z < .25); q[low, 1] = q[low, 1] * .6 - .12; return q
    P = H.smooth(H.grow(p, n, h.bvh, comb, 1.95 + .2 * (p[:, 2] > .4), 26, np.where(p[:, 2] > .3, .07, .045), .4, h.rng, gravity=.4, keep=keep), 4); P = H.curl(P, .035, 1.4, h.rng, .5)
    H.curves("hair", H.children(P, 24, .033, h.rng, .6, .004), .0058, hair_mat("#4a2c1e", .26), h.bone)
    band = tube([(math.sin(a) * .9, .02 + .02 * math.cos(a), .10 + math.cos(a) * 1.06) for a in np.linspace(-1.75, 1.75, 24)], .05, mat("band", "#2fd3e2", rough=.35, coat=.6), cyclic=False); band.parent = h.bone; return h

def inventor():
    h = Human("male", .7, {"caucasian": 1}, "#dba88a", eye=3.4, iris="#2f8f83", iris_size=.6, lash=0, body_x=.54, brow="#7d3a1b", freckles=True, blush_mix=.5, lip_mix=.3,
              tweaks={**SHORT, "head/head-oval": .4, "nose/nose-point-up": .5}, seed=11)
    h.cloth("#d99a1c", base_neck(h, .16), out=.08); coat = mat("lapel", "#c48612", rough=.55, coat=.3)
    collar(h, coat, lambda a: .06 + .12 * (1 - math.cos(a)) / 2 - .12 * max(0, math.cos(a)), .085, .07)
    for z in (-.42, -.7): bpy.ops.mesh.primitive_uv_sphere_add(radius=.045, location=(0, -.66, h.zn + z)); bpy.context.object.scale[1] = .5; bpy.context.object.data.materials.append(mat("btn", "#5b3a14", rough=.3, coat=1))
    p, n = h.scalp(1900, lambda x, y, z: not (y < -.45 and z < .5 + .08 * abs(x)) and not (abs(x) > .6 and y < -.1 and z < .1))
    def comb(q, r, t): return unit(r * np.array([1, .8, .35]) + np.array([0, 0, -.12]))
    P = H.smooth(H.grow(p, n, h.bvh, comb, np.where(p[:, 2] > .3, .44, .36), 24, .06, .7, h.rng)); P = H.curl(P, .055, 2.2, h.rng, .25)
    H.curves("hair", H.children(P, 18, .02, h.rng, .35, .003), .0062, hair_mat("#a8461c", .3), h.bone)
    # work goggles pushed up on the hair
    lea = mat("leather", "#4a2f1d", rough=.6, bump=.5, bump_scale=25); brass = mat("brass", "#c99a4a", rough=.22, metal=1); glass = mat("lens", "#7fd8cf", rough=.03, coat=1, metal=.35)
    s = tube([(math.sin(a) * .93, .05 - math.cos(a) * 1.13, .62 + .05 * math.cos(a) - .25 * (1 - math.cos(a)) / 2) for a in np.linspace(0, 6.283, 40, endpoint=False)], .035, lea); s.parent = h.bone
    for sx in (-1, 1):
        e = bpy.data.objects.new("g", None); bpy.context.collection.objects.link(e); e.location = (sx * .29, -1.1, .74); e.rotation_euler = (math.radians(-24), 0, math.radians(sx * 14)); e.parent = h.bone
        for rad, mi, m, dep in ((.225, .05, brass, 0), (.2, .055, lea, .07)):
            bpy.ops.mesh.primitive_torus_add(major_radius=rad, minor_radius=mi, major_segments=48, rotation=(math.pi / 2, 0, 0), location=(0, dep, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(m); o.parent = e
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.21, segments=48, ring_count=24); o = bpy.context.object; o.scale = (1, .28, 1); bpy.ops.object.shade_smooth(); o.data.materials.append(glass); o.parent = e
    return h

def hijab():
    h = Human("female", .7, {"caucasian": .8, "asian": .1, "african": .1}, "#cf9d78", eye=3.5, iris="#6b4023", iris_size=.6, lash=.95, body_x=.6, brow="#33211a", lips="#b0525a", lip_mix=.42, blush_mix=.45,
              tweaks={**SHORT, "head/head-oval": .3})
    cl = mat("scarf", "#2f9294", rough=.8, sheen=.6, bump=.25, bump_scale=70); h.cloth("#1d3d5c", base_neck(h), out=.05)
    def shell(name, k, rows, cols, fn, bone):
        V = [fn(i / rows, j / cols) for i in range(rows + 1) for j in range(cols)]; F = [(i * cols + j, i * cols + (j + 1) % cols, (i + 1) * cols + (j + 1) % cols, (i + 1) * cols + j) for i in range(rows) for j in range(cols)]
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], F); me.update(); me.polygons.foreach_set("use_smooth", [True] * len(F)); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(cl)
        so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = k; so.offset = 1; su = o.modifiers.new("s", "SUBSURF"); su.render_levels = 1
        if bone: o.parent = h.bone
        return o
    # from the opening around the face, over the head, to the back
    def hood(u, w):
        a = w * 2 * math.pi; c, s = math.sin(a), math.cos(a); rx, rz = .585, (.70 if s > 0 else .92); face = np.array([c * rx, -.62 + .1 * abs(c) ** 2 + (.06 if s < 0 else 0) * abs(s), s * rz - .12])
        th = u * math.pi * .86 + .42; R = np.array([.93, 1.13, 1.12]); sph = np.array([c * math.sin(th) * R[0], .1 - math.cos(th) * R[1], s * math.sin(th) * R[2] - (.02 if s > 0 else .02)])
        k = smooth01(np.array([u]), 0, .22)[0]; p = face * (1 - k) + sph * k; p[2] += .012 * math.sin(a * 9 + u * 7) * k * (1 - u); p[0] *= 1 + .014 * math.sin(u * 26 + s * 2) * k; return p
    o = shell("hood", .035, 34, 72, hood, True)
    # under the chin and around the neck, folded, down to the shoulders
    def drape(u, w):
        a = w * 2 * math.pi; r = .60 + .52 * u ** 1.5; f = .045 * math.sin(u * 15 + 1.7 * math.sin(a + .6)) + .02 * math.sin(a * 7 + u * 5) * u
        return np.array([math.sin(a) * (r + f) * 1.12, .04 - math.cos(a) * (r + f) * .92, -.62 - .82 * u + .10 * math.sin(a + .5) * (1 - u)])
    shell("drape", .04, 30, 80, drape, False)
    return h

def astro():
    h = Human("male", .8, {"african": .5, "caucasian": .5}, "#8f5d3c", eye=3.4, iris="#3d2415", iris_size=.6, lash=0, body_x=.5, brow="#120c0a", lips="#8a4a40", lip_mix=.35, blush="#a34a35", blush_mix=.3,
              tweaks={**SHORT, "head/head-round": .3})
    p, n = h.scalp(1500, lambda x, y, z: not (y < -.45 and z < .5 + .08 * abs(x)) and not (abs(x) > .6 and y < -.1 and z < .1))
    P = H.smooth(H.grow(p, n, h.bvh, lambda q, r, t: unit(r), .16, 12, .03, .8, h.rng)); P = H.curl(P, .022, 2, h.rng, .2); H.curves("hair", H.children(P, 16, .02, h.rng, .4, .002), .005, hair_mat("#130e0c", .4), h.bone)
    white = mat("suit", "#e9eef2", rough=.45, coat=.35); fab = mat("fabric", "#dfe5ea", rough=.8, sheen=.3, bump=.5, bump_scale=10); org = mat("orange", "#ef6f2a", rough=.35, coat=.6); metal = mat("metal", "#aebac4", rough=.22, metal=1)
    h.cloth("#dfe5ea", lambda x, y, z: z < h.zn - .02, out=.17)
    def tor(R, r, loc, m, sc=(1, 1, 1), rt=(0, 0, 0), par=None):
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=72, minor_segments=20, location=loc, rotation=rt); o = bpy.context.object; o.scale = sc; bpy.ops.object.shade_smooth(); o.data.materials.append(m)
        if par: o.parent = par
        return o
    tor(.78, .11, (0, .04, -1.02), metal, (1, .95, 1)); tor(.84, .06, (0, .04, -1.13), org, (1, .95, 1))
    # the helmet: a white shell open at the front, with clear glass
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.2, segments=96, ring_count=64, location=(0, .02, -.02), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; o.scale = (1.0, 1.0, 1.02); bpy.ops.object.transform_apply(rotation=True, scale=True, location=False)
    me = o.data; import bmesh; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median().x / .93) ** 2 + ((f.calc_center_median().z - .02) / .86) ** 2 < 1 and f.calc_center_median().y < 0], context="FACES"); bm.to_mesh(me); bm.free()
    bpy.ops.object.shade_smooth(); me.materials.append(white); so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = .05; so.offset = 1; o.parent = h.bone
    rim = tube([(math.sin(a) * .945, .02 - math.sqrt(max(.01, 1.22 ** 2 - (math.sin(a) * .945) ** 2 - (math.cos(a) * .875) ** 2)), math.cos(a) * .875) for a in np.linspace(0, 6.283, 60, endpoint=False)], .055, org); rim.parent = h.bone
    g = bpy.data.materials.new("visor"); g.use_nodes = True; nt = g.node_tree; nt.nodes.clear(); out = nt.nodes.new("ShaderNodeOutputMaterial"); mx = nt.nodes.new("ShaderNodeMixShader"); tr = nt.nodes.new("ShaderNodeBsdfTransparent"); tr.inputs[0].default_value = (.9, .97, 1, 1); gl = nt.nodes.new("ShaderNodeBsdfGlossy"); gl.inputs["Roughness"].default_value = .03
    lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.inputs[0].default_value = .22; nt.links.new(lw.outputs["Fresnel"], mx.inputs[0]); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(gl.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.165, segments=96, ring_count=64, location=(0, .02, -.02)); o = bpy.context.object; bpy.ops.object.shade_smooth(); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().y > -.2], context="FACES"); bm.to_mesh(o.data); bm.free(); o.data.materials.append(g); o.parent = h.bone; o.visible_shadow = False
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(radius=.27, depth=.16, vertices=64, location=(sx * 1.2, .1, -.04), rotation=(0, math.pi / 2, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(org); b = o.modifiers.new("b", "BEVEL"); b.width = .04; b.segments = 4; o.parent = h.bone
    return h
WHO = dict(inventor=inventor, boy=boy, girl=girl, hijab=hijab, astro=astro)
