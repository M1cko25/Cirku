"""Draw flat 2D textures (silkscreen, breadboard hole maps) by rendering a layout with Cycles.

Blender's Python has no imaging library, so we build the layout from emission-only quads, discs and
text in a temporary scene, render it top-down with an orthographic camera, and load the PNG back.
Coordinates are in mm on the same rectangle as the planar UVs of the target face.
"""
import math
import os

import bpy
from mathutils import Vector

from .common import MM, MeshBuilder
from .materials import _hex


class Layout:
    def __init__(self, rect_mm, background="#ffffff"):
        self.bounds = rect_mm  # xmin, ymin, xmax, ymax
        self.background = background
        self.rects = []   # (cx, cy, w, h, color, rot)
        self.discs = []   # (cx, cy, r, color)
        self.texts = []   # (x, y, text, size, color, align, rot)

    def rect(self, cx, cy, w, h, color, rot=0.0):
        self.rects.append((cx, cy, w, h, color, rot))

    def line(self, x0, y0, x1, y1, width, color):
        dx, dy = x1 - x0, y1 - y0
        length = math.hypot(dx, dy)
        self.rects.append(((x0 + x1) / 2, (y0 + y1) / 2, length, width, color, math.degrees(math.atan2(dy, dx))))

    def disc(self, cx, cy, r, color):
        self.discs.append((cx, cy, r, color))

    def text(self, x, y, s, size, color="#ffffff", align="CENTER", rot=0.0):
        self.texts.append((x, y, s, size, color, align, rot))

    # ------------------------------------------------------------------ render

    def render(self, out_path, px_width):
        """px_width = pixels along the longer side."""
        x0, y0, x1, y1 = self.bounds
        w, h = x1 - x0, y1 - y0
        if h > w:  # px_width is the longest side
            px_width, px_height = max(1, round(px_width * w / h)), px_width
        else:
            px_height = max(1, round(px_width * h / w))
        prev_scene = bpy.context.window.scene if bpy.context.window else bpy.context.scene
        sc = bpy.data.scenes.new("_tex2d")
        mats = {}

        def emit(color):
            if color not in mats:
                m = bpy.data.materials.new(f"_tex_{color}")
                m.use_nodes = True
                nt = m.node_tree
                nt.nodes.clear()
                e = nt.nodes.new("ShaderNodeEmission")
                e.inputs["Color"].default_value = _hex(color)
                e.inputs["Strength"].default_value = 1.0
                o = nt.nodes.new("ShaderNodeOutputMaterial")
                nt.links.new(e.outputs[0], o.inputs[0])
                mats[color] = m
            return mats[color]

        temp_objs = []
        # background + rects + discs in one mesh, layered by z (mm)
        mb = MeshBuilder("_tex_shapes")
        for c in [self.background] + [r[4] for r in self.rects] + [d[3] for d in self.discs]:
            emit(c)
        mb.quad(((x0 + x1) / 2, (y0 + y1) / 2, 0.0), (w * 1.02, h * 1.02), f"_tex_{self.background}")
        for i, (cx, cy, rw, rh, c, rot) in enumerate(self.rects):
            faces = mb.quad((0, 0, 0.01 + i * 1e-6), (rw, rh), f"_tex_{c}")
            import mathutils
            m = mathutils.Matrix.Translation(Vector((cx, cy, 0)) * MM) @ mathutils.Matrix.Rotation(math.radians(rot), 4, "Z")
            for f in faces:
                for v in f.verts:
                    v.co = m @ v.co
        for i, (cx, cy, r, c) in enumerate(self.discs):
            mb.cylinder((cx, cy, 0.02 + i * 0.003), r, 0.001, f"_tex_{c}", segments=24, smooth=False)
        shapes = mb.build(sc.collection)
        temp_objs.append(shapes)

        for (x, y, s, size, c, align, rot) in self.texts:
            cu = bpy.data.curves.new("_tex_txt", "FONT")
            cu.body = s
            cu.size = size * MM
            cu.align_x = align
            cu.align_y = "CENTER"
            ob = bpy.data.objects.new("_tex_txt", cu)
            ob.location = (x * MM, y * MM, 0.05 * MM)
            ob.rotation_euler = (0, 0, math.radians(rot))
            ob.data.materials.append(emit(c))
            sc.collection.objects.link(ob)
            temp_objs.append(ob)

        cam_data = bpy.data.cameras.new("_tex_cam")
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = max(w, h) * MM
        cam_data.clip_start = 0.001
        cam_data.clip_end = 1.0
        cam = bpy.data.objects.new("_tex_cam", cam_data)
        cam.location = ((x0 + x1) / 2 * MM, (y0 + y1) / 2 * MM, 0.05)
        sc.collection.objects.link(cam)
        sc.camera = cam

        r = sc.render
        r.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = 16
        sc.cycles.use_denoising = False
        sc.cycles.max_bounces = 0
        r.resolution_x, r.resolution_y, r.resolution_percentage = px_width, px_height, 100
        r.film_transparent = False
        sc.view_settings.view_transform = "Standard"
        sc.view_settings.look = "None"
        sc.world = bpy.data.worlds.new("_tex_world")
        sc.world.color = (0, 0, 0)
        r.image_settings.file_format = "PNG"
        r.image_settings.color_mode = "RGB"
        r.filepath = out_path
        os.makedirs(os.path.dirname(out_path), exist_ok=True)

        if bpy.context.window:
            bpy.context.window.scene = sc
        bpy.ops.render.render(write_still=True, scene=sc.name)
        if bpy.context.window:
            bpy.context.window.scene = prev_scene

        # clean up
        for ob in temp_objs + [cam]:
            data = ob.data
            bpy.data.objects.remove(ob)
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
        bpy.data.cameras.remove(cam_data)
        for m in mats.values():
            bpy.data.materials.remove(m)
        world = sc.world
        bpy.data.scenes.remove(sc)
        bpy.data.worlds.remove(world)

        img = bpy.data.images.load(out_path, check_existing=False)
        img.name = os.path.splitext(os.path.basename(out_path))[0]
        img.pack()
        return img


def label_texture(name, w_mm, h_mm, lines, out_dir, bg="#141414", fg="#d8d8d8", px=256, size=None):
    """Small decal texture: `lines` of text centred on a w x h mm plate. Returns a packed image."""
    lay = Layout((0, 0, w_mm, h_mm), background=bg)
    n = len(lines)
    size = size or min(h_mm / (n + 0.8), w_mm / max(len(s) for s in lines) * 1.5)
    for i, s in enumerate(lines):
        y = h_mm / 2 + (n - 1) / 2 * size * 1.15 - i * size * 1.15
        lay.text(w_mm / 2, y, s, size, fg)
    return lay.render(os.path.join(out_dir, f"{name}.png"), px)
