"""GLB export and thumbnail rendering."""
import math
import os

import bpy
from mathutils import Vector

from .common import descendants


def export_glb(root, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root] + descendants(root):
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True,
        export_yup=True, export_apply=True, export_extras=True,
        export_materials="EXPORT", export_cameras=False, export_lights=False,
        export_animations=False, export_draco_mesh_compression_enable=False)
    return os.path.getsize(path)


def _bounds(root):
    pts = []
    for o in descendants(root):
        if o.type == "MESH":
            pts.extend(o.matrix_world @ Vector(c) for c in o.bound_box)
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def render_thumbnail(root, path, size=512, samples=48, lit=False):
    """Three-quarter view, transparent background. Temporary camera/lights are removed afterwards.
    lit=True turns light_ emissions on for a preview (the saved .blend keeps them dark)."""
    sc = bpy.context.scene
    lo, hi = _bounds(root)
    center = (lo + hi) / 2
    radius = (hi - lo).length / 2

    temp = []
    cam_data = bpy.data.cameras.new("_thumb_cam")
    cam_data.lens = 85
    cam_data.clip_start = radius * 0.01
    cam_data.clip_end = radius * 100
    cam = bpy.data.objects.new("_thumb_cam", cam_data)
    direction = Vector((1.0, -1.25, 0.95)).normalized()
    fov = 2 * math.atan(cam_data.sensor_width / (2 * cam_data.lens))
    dist = radius / math.sin(fov / 2) * 1.02
    cam.location = center + direction * dist
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam
    temp.append(cam)

    def light(name, kind, energy, loc, size_=None):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        if size_:
            ld.size = size_
        lo_ = bpy.data.objects.new(name, ld)
        lo_.location = loc
        lo_.rotation_euler = (center - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(lo_)
        temp.append(lo_)

    light("_key", "SUN", 3.0, center + Vector((-1, -2, 3)) * radius)
    light("_fill", "SUN", 1.0, center + Vector((3, 1, 1)) * radius)
    light("_rim", "SUN", 1.5, center + Vector((0, 3, 2)) * radius)

    world = bpy.data.worlds.new("_thumb_world")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.8, 0.82, 0.85, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    old_world = sc.world
    sc.world = world

    lit_mats = []
    if lit:
        for m in bpy.data.materials:
            if m.name.startswith("M_Emit_"):
                m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 4.0
                lit_mats.append(m)

    r = sc.render
    r.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    r.resolution_x = r.resolution_y = size
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "AgX"
    r.filepath = path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.render.render(write_still=True)

    for m in lit_mats:
        m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.0
    sc.world = old_world
    bpy.data.worlds.remove(world)
    for o in temp:
        data = o.data
        bpy.data.objects.remove(o)
        if isinstance(data, bpy.types.Camera):
            bpy.data.cameras.remove(data)
        else:
            bpy.data.lights.remove(data)
    sc.camera = None
