# The 3D characters over the typing box

`www/peek/*.webp` are pictures of 3D models made here with Blender (Cycles). The five people start from MakeHuman's base
mesh (CC0, public domain); their hair, skin, eyes and clothes, and all of the robot, cat, panda, dinosaur and ghost, are made
in these files.

To make them again, in this folder:

    python3 -m venv venv && venv/bin/pip install bpy pillow numpy
    git clone --depth 1 https://github.com/makehumancommunity/mpfb2
    venv/bin/python frames.py "range(16)"        # all looks of all characters (about half an hour), or: frames.py "[5]" cat
    venv/bin/python hands.py
    venv/bin/python pack.py ../../www/peek && cd ../.. && npm run manifest

The order of the 16 looks is in `frames.py` and in `LOOKS` in `www/peek.js`.
