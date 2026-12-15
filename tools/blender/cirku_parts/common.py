"""Shared helpers for Cirku part generators (Blender 5.x, bpy).

Conventions (see vault/06 Design/3D Asset Plan.md, section 3):
- 1 Blender unit = 1 metre, real size. Helpers take millimetres and convert with MM.
- Z-up in Blender; the glTF exporter writes Y-up.
- One root empty `part_<id>` at the seating-plane centre; every other object is its descendant.
- Pins are empties `pin_<pinId>` at the contact point; local +Z points the way a wire leaves.
"""
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

MM = 0.001
PITCH = 2.54  # mm, 0.1 inch


# --------------------------------------------------------------------------- scene

def reset_scene():
    """Empty the file and set metric units, scale 1.0, metres."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = "METRIC"
    s.unit_settings.scale_length = 1.0
    s.unit_settings.length_unit = "MILLIMETERS"  # display only; data stays in metres
    return s


def part_collection(part_id):
    col = bpy.data.collections.new(part_id)
    bpy.context.scene.collection.children.link(col)
    return col


def make_root(part_id, col, **props):
    root = bpy.data.objects.new(f"part_{part_id}", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.005
    root["cirku_part"] = part_id
    root["cirku_version"] = 1
    for k, v in props.items():
        root[k] = v
    col.objects.link(root)
    return root


def make_empty(name, parent, col, loc_mm=(0, 0, 0), rot_deg=(0, 0, 0), size=0.0015, display="SINGLE_ARROW", **props):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = display
    e.empty_display_size = size
    e.location = Vector(loc_mm) * MM
    e.rotation_euler = Euler([math.radians(a) for a in rot_deg])
    e.parent = parent
    for k, v in props.items():
        e[k] = v
    col.objects.link(e)
    return e


def make_pin(pin_id, parent, col, loc_mm, direction="up", **props):
    """Pin empty. direction 'up' = wire leaves along +Z (header hole, breadboard hole);
    'down' = along -Z (through-hole leg tip going into a breadboard)."""
    rot = (0, 0, 0) if direction == "up" else (180, 0, 0)
    return make_empty(f"pin_{pin_id}", parent, col, loc_mm, rot, **props)


# --------------------------------------------------------------------------- mesh building

class MeshBuilder:
    """Builds one mesh object from primitives, each with its own material slot.
    All sizes/positions in mm."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []  # material names, index = slot
        self.smooth_faces = set()

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _finish(self, verts, mat, smooth=False):
        idx = self._slot(mat)
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = idx
            f.smooth = smooth
        return faces

    @staticmethod
    def _matrix(center, size=(1, 1, 1), rot_deg=(0, 0, 0)):
        t = Matrix.Translation(Vector(center) * MM)
        r = Euler([math.radians(a) for a in rot_deg]).to_matrix().to_4x4()
        s = Matrix.Diagonal((size[0] * MM, size[1] * MM, size[2] * MM, 1.0))
        return t @ r @ s

    def box(self, center, size, mat, rot_deg=(0, 0, 0)):
        """Axis-aligned box: center (x,y,z) mm, size (sx,sy,sz) mm."""
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=self._matrix(center, size, rot_deg))
        return self._finish(res["verts"], mat)

    def box_z0(self, x, y, z0, sx, sy, sz, mat):
        """Box whose bottom sits at z0 (mm)."""
        return self.box((x, y, z0 + sz / 2), (sx, sy, sz), mat)

    def cylinder(self, center, radius, depth, mat, segments=16, rot_deg=(0, 0, 0), radius2=None, smooth=True, caps=True):
        """Cylinder/cone along local Z, centred on `center` (mm)."""
        r2 = radius if radius2 is None else radius2
        res = bmesh.ops.create_cone(
            self.bm, cap_ends=caps, cap_tris=False, segments=segments,
            radius1=radius, radius2=r2, depth=depth,  # mm; matrix scales to metres
            matrix=self._matrix(center, (1, 1, 1), rot_deg))
        faces = self._finish(res["verts"], mat, smooth)
        if smooth and caps:  # keep caps flat
            for f in faces:
                if len(f.verts) > 4:
                    f.smooth = False
        return faces

    def hemisphere(self, center, radius, mat, u=16, v=8):
        """Upper half of a sphere (dome), base at center z."""
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=v * 2, radius=radius,  # mm; matrix scales
                                        matrix=self._matrix(center))
        verts = res["verts"]
        cz = center[2] * MM
        low = [vv for vv in verts if vv.co.z < cz - 1e-7]
        bmesh.ops.delete(self.bm, geom=low, context="VERTS")
        keep = [vv for vv in verts if vv.is_valid]
        return self._finish(keep, mat, smooth=True)

    def quad(self, center, size_xy, mat):
        """Flat upward-facing quad (decal, hole mark)."""
        cx, cy, cz = center
        hx, hy = size_xy[0] / 2, size_xy[1] / 2
        vs = [self.bm.verts.new(Vector((x, y, cz)) * MM) for x, y in
              ((cx - hx, cy - hy), (cx + hx, cy - hy), (cx + hx, cy + hy), (cx - hx, cy + hy))]
        f = self.bm.faces.new(vs)
        f.material_index = self._slot(mat)
        return {f}

    def _uv(self):
        return self.bm.loops.layers.uv.verify()

    def decal(self, center, size, mat, facing="-y", uv_rect=(0.0, 0.0, 1.0, 1.0)):
        """Label quad facing -y / +y / -x / +x / +z / -z. UVs cover uv_rect (u0, v0, u1, v1), default 0..1
        (u left->right as seen, v up). A sub-rect lets many keys share one texture."""
        cx, cy, cz = center
        hw, hh = size[0] / 2, size[1] / 2
        if facing == "-y":
            corners = [(cx - hw, cy, cz - hh), (cx + hw, cy, cz - hh), (cx + hw, cy, cz + hh), (cx - hw, cy, cz + hh)]
        elif facing == "+y":
            corners = [(cx + hw, cy, cz - hh), (cx - hw, cy, cz - hh), (cx - hw, cy, cz + hh), (cx + hw, cy, cz + hh)]
        elif facing == "+z":  # size = (w along x, d along y), cz = height
            hd = size[1] / 2
            corners = [(cx - hw, cy - hd, cz), (cx + hw, cy - hd, cz), (cx + hw, cy + hd, cz), (cx - hw, cy + hd, cz)]
        elif facing == "-z":  # seen from below
            hd = size[1] / 2
            corners = [(cx + hw, cy - hd, cz), (cx - hw, cy - hd, cz), (cx - hw, cy + hd, cz), (cx + hw, cy + hd, cz)]
        elif facing == "+x":
            corners = [(cx, cy - hw, cz - hh), (cx, cy + hw, cz - hh), (cx, cy + hw, cz + hh), (cx, cy - hw, cz + hh)]
        else:  # -x
            corners = [(cx, cy + hw, cz - hh), (cx, cy - hw, cz - hh), (cx, cy - hw, cz + hh), (cx, cy + hw, cz + hh)]
        vs = [self.bm.verts.new(Vector(c) * MM) for c in corners]
        f = self.bm.faces.new(vs)
        f.material_index = self._slot(mat)
        uv = self._uv()
        u0, v0, u1, v1 = uv_rect
        for loop, coord in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
            loop[uv].uv = coord
        return {f}

    def wrap_uv(self, faces, cx_mm, cy_mm, z0_mm, height_mm):
        """Cylindrical UVs on side faces: u = angle around (cx, cy) / 2pi, v = height fraction."""
        uv = self._uv()
        for f in faces:
            if len(f.verts) != 4:
                continue
            us = []
            for loop in f.loops:
                co = loop.vert.co / MM
                us.append((math.atan2(co.y - cy_mm, co.x - cx_mm) / (2 * math.pi)) % 1.0)
            if max(us) - min(us) > 0.5:
                us = [u + 1.0 if u < 0.5 else u for u in us]
            for loop, u in zip(f.loops, us):
                loop[uv].uv = (u, (loop.vert.co.z / MM - z0_mm) / height_mm)

    def build(self, col, parent=None, origin_mm=None, **props):
        """Create the object. origin_mm: pivot point (for ctrl_/anim_ meshes); geometry is
        shifted so the object's origin sits there with identity transform-local data."""
        me = bpy.data.meshes.new(self.name)
        if origin_mm is not None:
            off = Vector(origin_mm) * MM
            for v in self.bm.verts:
                v.co -= off
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(self.name, me)
        for m in self.mats:
            ob.data.materials.append(bpy.data.materials[m])
        if origin_mm is not None:
            ob.location = Vector(origin_mm) * MM
        ob.parent = parent
        for k, v in props.items():
            ob[k] = v
        col.objects.link(ob)
        return ob


def planar_uv(ob, layer="UVMap", rect_mm=None, faces=None):
    """Top-down planar UVs: u = x across rect, v = y across rect (rect = xmin, ymin, xmax, ymax in mm,
    in the object's local space). Default rect = object bounds."""
    me = ob.data
    uv = me.uv_layers.get(layer) or me.uv_layers.new(name=layer)
    if rect_mm is None:
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    else:
        x0, y0, x1, y1 = (c * MM for c in rect_mm)
    for poly in me.polygons:
        if faces is not None and poly.index not in faces:
            continue
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = ((co.x - x0) / (x1 - x0), (co.y - y0) / (y1 - y0))
    return uv


def triangle_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def descendants(root):
    out = []
    stack = list(root.children)
    while stack:
        o = stack.pop()
        out.append(o)
        stack.extend(o.children)
    return out
