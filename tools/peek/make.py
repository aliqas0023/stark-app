"""Turns the drawings in art.js into the pictures the app uses. Run: python3 make.py ../../www/peek   (needs node, Chrome, playwright, pillow)"""
import io, json, os, subprocess, sys
from PIL import Image
from playwright.sync_api import sync_playwright
TO = sys.argv[1]; os.makedirs(TO, exist_ok=True); tot = 0
A = json.loads(subprocess.run(["node", "-e", "const a=require('./art.js');console.log(JSON.stringify({K:a.KINDS,L:Object.fromEntries(a.KINDS.map(k=>[k,a.POSES.map(p=>a.draw(k,p))])),H:a.KINDS.map(a.hand)}))"], capture_output=True, text=True, check=True).stdout)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); pg = b.new_page()
    def grid(svgs, size, cols, name, q):
        global tot
        pg.set_viewport_size({"width": size * cols, "height": size * -(-len(svgs) // cols)})
        pg.set_content(f"<style>*{{margin:0}}body{{background:transparent;display:grid;grid-template-columns:repeat({cols},{size}px)}}div,svg{{width:{size}px;height:{size}px;display:block;overflow:hidden}}</style>" + "".join(f"<div>{s}</div>" for s in svgs))
        f = f"{TO}/{name}.webp"; Image.open(io.BytesIO(pg.screenshot(omit_background=True))).save(f, quality=q, alpha_quality=92, method=6); tot += os.path.getsize(f); print(name, os.path.getsize(f))
    for k in A["K"]: grid(A["L"][k], 360, 4, k, 80)
    grid(A["H"], 96, len(A["K"]), "hands", 92); grid([A["L"][k][5] for k in A["K"]], 220, len(A["K"]), "faces", 84); b.close()
print("total", tot)
