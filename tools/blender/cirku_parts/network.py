"""Network props: generic home Wi-Fi router (access point for Phase 5.3).

The router is placed in the room, not wired into circuits, so it has no pins. Front panel faces -Y,
antennas stand on the back edge (+Y). The app lights `light_power`, `light_internet`, `light_wifi`
and `light_lan` from the network model. No brand, no logos, no textures.
"""
import math

import bmesh

from .common import MM, MeshBuilder, make_root, part_collection
from .materials import emit_material, principled

W, D, H = 200.0, 130.0, 31.0  # body (mm); feet add FOOT below
FOOT = 4.0
CORNER_R = 14.0  # plan-view corner radius
TOP_R = 4.0  # rounding of the top edges


def _rounded_body(mb, mat):
    """Box with rounded vertical corners and softened top/bottom edges (bmesh bevel, low segment count)."""
    faces = mb.box((0, 0, FOOT + H / 2), (W, D, H), mat)
    verts = {v for f in faces for v in f.verts}
    edges = {e for v in verts for e in v.link_edges}
    vertical = [e for e in edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
    bmesh.ops.bevel(mb.bm, geom=vertical, offset=CORNER_R * MM, segments=4, profile=0.5, affect="EDGES")
    mb.bm.normal_update()
    z_top = (FOOT + H) * MM
    z_bot = FOOT * MM
    top = [e for e in mb.bm.edges
           if all(abs(v.co.z - z_top) < 1e-7 for v in e.verts)
           and len([f for f in e.link_faces if f.normal.z < 0.5]) == 1]
    bmesh.ops.bevel(mb.bm, geom=top, offset=TOP_R * MM, segments=2, profile=0.5, affect="EDGES")
    mb.bm.normal_update()
    bot = [e for e in mb.bm.edges
           if all(abs(v.co.z - z_bot) < 1e-7 for v in e.verts)
           and len([f for f in e.link_faces if f.normal.z > -0.5]) == 1]
    bmesh.ops.bevel(mb.bm, geom=bot, offset=1.5 * MM, segments=1, profile=0.5, affect="EDGES")
    mb.bm.normal_update()
    for f in mb.bm.faces:
        f.material_index = mb._slot(mat)
        f.smooth = abs(f.normal.z) < 0.999  # flat top/bottom, smooth rounded sides


def build_router(part_id="wifi_router", tex_dir=None):
    """Generic home Wi-Fi router, about 200 x 35 x 130 mm (W x H x D) on four rubber feet."""
    _ = tex_dir  # no textures: unbranded, plain plastic
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="network")
    principled("M_Plastic_Matte_Dark", "#1e2023", 0.0, 0.75)
    principled("M_Plastic_Yellow_Port", "#d9a520", 0.0, 0.5)
    fy, by = -D / 2, D / 2  # front / back faces
    top = FOOT + H

    body = MeshBuilder("body")
    _rounded_body(body, "M_Plastic_Matte_Dark")
    body.build(col, root)

    det = MeshBuilder("details")
    # glossy front band where the status LEDs sit
    det.box((0, fy + 0.4, FOOT + H * 0.5), (W - 2 * CORNER_R - 4.0, 1.2, 9.0), "M_Plastic_Black")
    # vent slots on the top, back half
    for i in range(7):
        x = -45.0 + i * 15.0
        det.box((x, 22.0, top + 0.05), (8.0, 46.0, 0.2), "M_Hole")
    # rubber feet
    for sx in (-1, 1):
        for sy in (-1, 1):
            det.cylinder((sx * (W / 2 - 22.0), sy * (D / 2 - 18.0), FOOT / 2), 6.0, FOOT, "M_Rubber", segments=12)
    # back panel: WAN (blue) + 4 LAN (yellow) RJ45 openings, DC jack, reset hole
    pz = FOOT + 11.0
    for i in range(5):
        x = -60.0 + i * 17.0
        col_mat = "M_Plastic_Blue" if i == 0 else "M_Plastic_Yellow_Port"
        det.box((x, by + 0.6, pz), (15.0, 1.2, 13.0), col_mat)  # coloured surround
        det.box((x, by + 1.25, pz + 0.5), (12.0, 0.1, 10.0), "M_Hole")  # opening
        det.box((x, by + 1.3, pz - 3.0), (4.0, 0.1, 2.0), "M_Metal_Gold")  # contacts glint
    det.cylinder((45.0, by + 1.0, pz), 5.0, 2.0, "M_Plastic_Black", segments=16, rot_deg=(90, 0, 0))
    det.cylinder((45.0, by + 2.05, pz), 3.2, 0.1, "M_Hole", segments=16, rot_deg=(90, 0, 0), smooth=False)
    det.cylinder((62.0, by + 0.3, pz), 1.2, 0.6, "M_Hole", segments=8, rot_deg=(90, 0, 0), smooth=False)
    # antenna hinges on the back edge
    ants = (-70.0, 0.0, 70.0)
    hz = top - 6.0
    for x in ants:
        det.box((x, by + 3.0, hz), (12.0, 6.0, 10.0), "M_Plastic_Matte_Dark")
        det.cylinder((x, by + 6.0, hz), 5.0, 12.0, "M_Plastic_Matte_Dark", segments=12, rot_deg=(0, 90, 0))
    det.build(col, root)

    # antennas: rounded rods, tilted back and splayed outwards (static, not animated)
    a = MeshBuilder("antennas")
    L = 150.0
    for x, splay in zip(ants, (-12.0, 0.0, 12.0)):
        tilt = -10.0  # lean back (+Y)
        # direction of the rod after rotating (tilt about X, then splay about Y)
        rx, ry = math.radians(tilt), math.radians(splay)
        dx = math.sin(ry) * math.cos(rx)
        dy = -math.sin(rx)
        dz = math.cos(ry) * math.cos(rx)
        bx, byy, bz = x, by + 6.0, hz
        c = (bx + dx * L / 2, byy + dy * L / 2, bz + dz * L / 2)
        a.cylinder(c, 5.0, L, "M_Plastic_Matte_Dark", segments=12, rot_deg=(tilt, splay, 0), radius2=4.2, caps=False)
        a.hemisphere((bx + dx * L, byy + dy * L, bz + dz * L), 4.2, "M_Plastic_Matte_Dark", u=12, v=3)
        # the hemisphere is built upright; tilt is small so the cap still reads as rounded
    a.build(col, root)

    # status LEDs on the front band, left to right
    for i, (name, lit) in enumerate((("power", "#22c55e"), ("internet", "#22c55e"),
                                     ("wifi", "#3b82f6"), ("lan", "#22c55e"))):
        emit_material(name, lit)
        m = MeshBuilder(f"light_{name}")
        m.box((-30.0 + i * 20.0, fy - 0.35, FOOT + H * 0.5), (6.0, 0.5, 2.2), f"M_Emit_{name}")
        m.build(col, root, channel="single")

    return root, dict(category="network", name="Wi-Fi router", budget="module", pins=[], fidelity="behavioural",
                      symbol=None,
                      properties={"ssid": "Cirku", "password": "", "channel": 6, "tx_power_dbm": 20, "enabled": True})
