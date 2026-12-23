"""A hand (or paw) holding on to the edge of the box, for each character."""
from frames import *; from creatures import *
def finger(x, m, r=.105, down=.26, up=.17, back=.25): return tube([(x * .96, back, up * .7), (x, .1, up), (x, -.06, up * .92), (x * 1.01, -.15, up * .25), (x * 1.02, -.155, -down * .55), (x * 1.02, -.14, -down)], r, m, cyclic=False, radii=[1.05, 1.05, 1.04, 1.0, .97, .86])
def ball(loc, sc, m): bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, location=loc); o = bpy.context.object; o.scale = sc; bpy.ops.object.shade_smooth(); o.data.materials.append(m); return o
def skin(tone, nail="#f0c3b4"):
    m = mat("s", tone, rough=.45, sss=1, bump=.1, bump_scale=30, sssr=(.62, .34, .24)); n = mat("n", nail, rough=.2, coat=.6)
    for x, d in ((-.315, .2), (-.105, .27), (.105, .285), (.315, .22)): finger(x, m, down=d); ball((x * 1.02, -.142, -d), (.09, .09, .07), m); ball((x * 1.02, -.238, -d + .015), (.056, .02, .066), n)
def glove():
    m = mat("g", "#e6ebef", rough=.8, sheen=.3, bump=.5, bump_scale=12); o = mat("o", "#ef6f2a", rough=.4, coat=.5)
    for x, d in ((-.32, .2), (-.107, .27), (.107, .28), (.32, .22)): finger(x, m, .118, d); ball((x * 1.02, -.142, -d), (.108, .112, .09), o)
def metal():
    w = mat("w", "#e8f0f4", rough=.25, coat=.8); d = mat("d", "#3c5d6e", rough=.35, metal=.9)
    for x in (-.24, 0, .24):
        finger(x, d, .07, .2); ball((x, -.02, .165), (.115, .16, .1), w); ball((x, -.155, -.02), (.115, .1, .105), w); ball((x, -.15, -.23), (.118, .1, .1), w)
class Paw(Creature):
    def __init__(self, base, tip, dark=False, claws=None):
        super().__init__(); m = mat("p", base, rough=.8); o = blob([(0, .12, .1, .36, .3, .15), (-.24, -.12, -.03, .13, .13, .19), (0, -.16, -.05, .14, .14, .21), (.24, -.12, -.03, .13, .13, .19)], m, .022, 4)
        B, T = col(base), col(tip); self.fur(o, 2600, lambda p: np.full(len(p), .05), lambda p: np.tile([0, -.35, -1.], (len(p), 1)), lambda p: np.where((p[:, 2] < .06)[:, None], T, B), r=.005, kids=8, spread=.014)
def claws():
    g = mat("scales", "#4da656", rough=.42, sss=.35, coat=.15, bump=.4, bump_scale=22); n = mat("claw", "#f3e2bd", rough=.25, coat=.5)
    for x, d in ((-.26, .16), (0, .2), (.26, .16)):
        finger(x, g, .135, d); ball((x * 1.02, -.142, -d), (.13, .13, .11), g); bpy.ops.mesh.primitive_cone_add(radius1=.062, radius2=.008, depth=.17, vertices=32, location=(x * 1.02, -.225, -d - .1), rotation=(math.pi - .25, 0, 0)); o = bpy.context.object; bpy.ops.object.shade_smooth(); o.data.materials.append(n)
def nub(): blob([(0, .1, .1, .3, .28, .16), (0, -.14, -.02, .24, .15, .24)], mat("sheet", "#eceafc", rough=.5, sss=1, sheen=.5, emit="#b9b4f0", power=.18, sssr=(.6, .6, 1)), .025, 8)
MAKE = dict(inventor=lambda: skin("#dba88a"), robot=metal, boy=lambda: skin("#c48a63", "#e0b195"), girl=lambda: skin("#d2a07a", "#a883dd"), hijab=lambda: skin("#cf9d78", "#eebfae"), astro=glove, cat=lambda: Paw("#d9762b", "#fff3e4"), panda=lambda: Paw("#17171b", "#1f1f25"), dino=claws, ghost=nub)
if __name__ == "__main__":
    for k in sys.argv[1:] or MAKE: scene(200, 40); camera(z=.09, width=1.0); MAKE[k](); render(f"{OUT}hand-{k}.png"); print("HAND", k, flush=True)
