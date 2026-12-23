"""Puts the rendered pictures together for the app: one 4 x 4 picture per character, a strip of hands and a strip of faces."""
import os, sys; from PIL import Image
OUT = "out/"; TO = sys.argv[1]; K = ["inventor", "robot", "boy", "girl", "hijab", "astro", "cat", "panda", "dino", "ghost"]; W = 360; os.makedirs(TO, exist_ok=True); tot = 0
def save(im, name, q):
    global tot
    im.save(f"{TO}/{name}.webp", quality=q, alpha_quality=88, method=6); tot += os.path.getsize(f"{TO}/{name}.webp"); print(name, os.path.getsize(f"{TO}/{name}.webp"))
for k in K:
    s = Image.new("RGBA", (W * 4, W * 4))
    for i in range(16): s.paste(Image.open(f"{OUT}{k}-{i:02d}.png").convert("RGBA"), (i % 4 * W, i // 4 * W))
    save(s, k, 84)
h = Image.new("RGBA", (96 * 10, 96)); f = Image.new("RGBA", (220 * 10, 220))
for i, k in enumerate(K):
    h.paste(Image.open(f"{OUT}hand-{k}.png").convert("RGBA").resize((96, 96), Image.LANCZOS), (i * 96, 0)); f.paste(Image.open(f"{OUT}{k}-05.png").convert("RGBA").resize((220, 220), Image.LANCZOS), (i * 220, 0))
save(h, "hands", 88); save(f, "faces", 84); print("total", tot)
