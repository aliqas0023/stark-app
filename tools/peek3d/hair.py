"""Strand hair: guides combed over the head, with children that gather into locks."""
import numpy as np, bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def tris(faces):
    out = []
    for f in faces:
        out.append((f[0], f[1], f[2]))
        if len(f) == 4: out.append((f[0], f[2], f[3]))
    return np.array(out)
def sample(co, tri, n, rng, weight=None):
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    nrm = np.cross(b - a, c - a); area = np.linalg.norm(nrm, axis=1); nrm /= area[:, None] + 1e-12
    p = area if weight is None else area * weight((a + b + c) / 3)
    k = rng.choice(len(tri), n, p=p / p.sum()); u, w = rng.random(n), rng.random(n); s = np.sqrt(u)
    bar = np.stack([1 - s, s * (1 - w), s * w], 1)
    return k, bar
def at(co, tri, k, bar): return (co[tri[k]] * bar[:, :, None]).sum(1)
def normals(co, tri, k, vn): return vn

def grow(roots, nrm, bvh, field, length, steps=14, lift=.04, stiff=.55, rng=None, gravity=0, keep=None):
    """field(p, root, t) -> the way to comb; every strand is kept outside the head, further out toward its middle."""
    n = len(roots); P = np.zeros((n, steps, 3)); P[:, 0] = roots; d = nrm.copy(); L = np.broadcast_to(length, n) if np.ndim(length) else np.full(n, length)
    lift_ = np.broadcast_to(lift, n)
    for s in range(1, steps):
        t = s / (steps - 1); want = field(P[:, s - 1], roots, t)
        d = d * stiff + want * (1 - stiff); d[:, 2] -= gravity * t
        d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9
        q = P[:, s - 1] + d * (L / (steps - 1))[:, None]
        for i in range(n):
            loc, no, _, dist = bvh.find_nearest(q[i])
            v = Vector(q[i]) - loc; h = lift_[i] * min(1, t * 3)
            inside = v.dot(no) < 0
            if inside or v.length < h: q[i] = loc + no * h
        if keep is not None: q = keep(q, roots)
        d = q - P[:, s - 1]; d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9
        P[:, s] = q
    return P
def smooth(P, it=2):
    for _ in range(it): P[:, 1:-1] = (P[:, :-2] + 2 * P[:, 1:-1] + P[:, 2:]) / 4
    return P
def curl(P, radius, turns, rng, start=.12):
    """Turns every guide into a coil around itself."""
    n, s, _ = P.shape; t = np.linspace(0, 1, s)
    T = np.gradient(P, axis=1); T /= np.linalg.norm(T, axis=2)[:, :, None] + 1e-9
    up = np.tile(np.array([.31, .22, .92]), (n, s, 1)); A = np.cross(T, up); A /= np.linalg.norm(A, axis=2)[:, :, None] + 1e-9; B = np.cross(T, A)
    ph = rng.random(n)[:, None] * 6.283; tr = np.broadcast_to(turns, n)[:, None] * rng.uniform(.8, 1.2, n)[:, None]; sg = np.where(rng.random(n) < .5, -1, 1)[:, None]
    a = ph + sg * tr * 6.283 * t[None]; r = radius * np.clip(t / start, 0, 1)[None] * rng.uniform(.75, 1.2, n)[:, None]
    return P + A * (np.cos(a) * r)[:, :, None] + B * (np.sin(a) * r)[:, :, None]
def children(P, k, spread, rng, clump=.75, frizz=.004, tip_len=(.8, 1.0)):
    n, s, _ = P.shape; t = np.linspace(0, 1, s)[None, :, None]
    off = rng.normal(size=(n, k, 1, 3)) * spread
    C = P[:, None] + off * (1 - clump * t[None])
    wob = rng.normal(size=(n, k, s, 3)) * frizz; wob = np.cumsum(wob, 2) * .6 + wob * .3; C = C + wob * t[None]
    C = C.reshape(n * k, s, 3)
    # uneven ends
    cut = rng.uniform(*tip_len, n * k); u = np.linspace(0, 1, s)[None] * cut[:, None] * (s - 1); i = np.clip(u.astype(int), 0, s - 2); f = (u - i)[:, :, None]
    r = np.arange(n * k)[:, None]; return C[r, i] * (1 - f) + C[r, i + 1] * f
def curves(name, C, radius, mat, parent=None, taper=.25, colors=None):
    n, s, _ = C.shape; hc = bpy.data.hair_curves.new(name); hc.add_curves([s] * n)
    hc.position_data.foreach_set("vector", C.reshape(-1).astype("f4"))
    ra = hc.attributes.get("radius") or hc.attributes.new("radius", "FLOAT", "POINT")
    ra.data.foreach_set("value", np.tile(radius * (1 - (1 - taper) * np.linspace(0, 1, s) ** 2), n).astype("f4"))
    if colors is not None:
        a = hc.attributes.new("tint", "FLOAT_COLOR", "CURVE"); A = np.ones((n, 4), "f4"); A[:, :3] = colors; a.data.foreach_set("color", A.reshape(-1))
    hc.materials.append(mat); o = bpy.data.objects.new(name, hc); bpy.context.collection.objects.link(o)
    if parent: o.parent = parent
    return o
