"""Every picture the app needs: 16 looks per character (4 x 4), a hand for each, and the small faces for Settings."""
import sys, os; from human import *; import people, creatures
WHO = {**people.WHO, **creatures.WHO}
S = dict(mouth_corner_puller=.6)
F = [dict(yaw=y, pitch=11, gx=y * .4, gy=-13, **S) for y in (-24, -12, 0, 12, 24)]                                  # 0-4 watching the words
F += [dict(pitch=2, **S), dict(pitch=3, blink=1, **S)]                                                               # 5 looking at you, 6 blink
F += [dict(yaw=y, pitch=-5, roll=y * .3, gx=y * .8, gy=17, brows_up=.6, mouth_pursing=.5) for y in (-14, -7, 0, 7, 14)]   # 7-11 thinking
F += [dict(pitch=-7, gy=13, brows_up=.35, mouth_corner_puller=.35)]                                                  # 12 reading the answer above
F += [dict(blink=1, joy=1, mouth_corner_puller=1, mouth_open=.5, brows_up=.5, squint=.3, roll=-4), dict(blink=1, joy=1, mouth_corner_puller=1, mouth_open=.8, brows_up=.7, squint=.3, roll=4)]   # 13-14 laughing
F += [dict(pitch=8, gy=8, mouth_depression=1, brows_inner=1, mouth_corner_puller=-.4)]                               # 15 sad
OUT = os.path.abspath("out") + "/"; os.makedirs(OUT, exist_ok=True)
# people laugh with their whole face; the others with closed, curved eyes
LAUGH = {13: dict(squint=.4, mouth_corner_puller=1.3, mouth_elevation=.4, mouth_open=.24, brows_up=.7, roll=-4), 14: dict(squint=.55, mouth_corner_puller=1.25, mouth_elevation=.3, mouth_open=.42, brows_up=.8, roll=4)}
def do(who, frames, res=360, spp=30):
    scene(res, spp); camera(z=-.2, width=3.3); h = WHO[who]()
    for i in frames:
        p = dict(F[i])
        if who in people.WHO: p = dict(LAUGH.get(i, p)); p.update(dict(wide=.28) if i < 6 or i in (7, 8, 9, 10, 11, 12) else {})
        t = time.time(); h.pose(**p); render(f"{OUT}{who}-{i:02d}.png"); print("DONE", who, i, round(time.time() - t, 1), flush=True)
if __name__ == "__main__":
    fr = eval(sys.argv[1]); who = sys.argv[2:] or list(WHO)
    for w in who: do(w, fr)
