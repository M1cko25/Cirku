"""Combine preview PNGs into one review sheet (grid, white background).

    blender -b --factory-startup -P tools/blender/contact_sheet.py -- out.png cols a.png b.png ...
"""
import sys

import bpy
import numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
out, cols, files = args[0], int(args[1]), args[2:]
imgs = [bpy.data.images.load(f) for f in files]
w, h = imgs[0].size
rows = (len(imgs) + cols - 1) // cols
sheet = np.ones((rows * h, cols * w, 4), dtype=np.float32)
for i, im in enumerate(imgs):
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    a = px[..., 3:4]
    rgb = px[..., :3] * a + (1 - a)  # over white
    r, c = rows - 1 - i // cols, i % cols  # Blender images are bottom-up
    sheet[r * h:(r + 1) * h, c * w:(c + 1) * w, :3] = rgb
out_img = bpy.data.images.new("sheet", cols * w, rows * h, alpha=False)
out_img.pixels = sheet.ravel()
out_img.filepath_raw = out
out_img.file_format = "PNG"
out_img.save()
