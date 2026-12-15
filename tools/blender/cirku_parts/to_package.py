"""to_package family: TO-92 (small transistors) and TO-220 (power transistors, MOSFETs, regulators).

Seating plane z = 0 = breadboard surface; legs point down (pins -Z) on the 2.54 mm grid, left to
right as seen from the front (the flat / printed face looks toward -Y). The printed part number is a
small decal texture (generic JEDEC numbers only, no maker logos).
"""
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import textured
from .texture2d import label_texture

PARTS = {
    "npn_2n2222": dict(pkg="TO-92", pins=["E", "B", "C"], text=["2N", "2222A"], name="NPN transistor 2N2222A",
                       props={"type": "npn", "hfe": 100, "vce_max": 40, "ic_max_a": 0.6}),
    "pnp_2n2907": dict(pkg="TO-92", pins=["E", "B", "C"], text=["2N", "2907A"], name="PNP transistor 2N2907A",
                       props={"type": "pnp", "hfe": 100, "vce_max": -60, "ic_max_a": -0.6}),
    "tip120": dict(pkg="TO-220", pins=["B", "C", "E"], text=["TIP120"], name="Darlington transistor TIP120",
                   props={"type": "npn_darlington", "hfe": 1000, "vce_max": 60, "ic_max_a": 5}),
    "mosfet_irlz44n": dict(pkg="TO-220", pins=["G", "D", "S"], text=["IRLZ44N"], name="N-channel MOSFET (logic level)",
                           props={"type": "nmos", "vgs_th": 2.0, "rds_on_ohm": 0.022, "vds_max": 55}),
    "regulator_7805": dict(pkg="TO-220", pins=["IN", "GND", "OUT"], text=["7805"], name="Voltage regulator 7805",
                           props={"vout": 5.0, "vin_min": 7.0, "vin_max": 35.0, "iout_max_a": 1.0}),
}

PIN_LABEL = {"E": "E", "B": "B", "C": "C", "G": "G", "D": "D", "S": "S", "IN": "IN", "GND": "GND", "OUT": "OUT"}


def _pin_type(pid):
    return {"GND": "gnd", "IN": "power", "OUT": "power"}.get(pid, "passive")


def build(part_id="npn_2n2222", leg_below=6.0, tex_dir=None):
    p = PARTS[part_id]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    xs = [-PITCH, 0.0, PITCH]
    body = MeshBuilder("body")
    legs = MeshBuilder("legs")

    if p["pkg"] == "TO-92":
        r, h, z0, flat = 2.4, 4.6, 3.0, -1.0
        faces = body.cylinder((0, 0, z0 + h / 2), r, h, "M_Plastic_Black", segments=20)
        for f in faces:
            for v in f.verts:
                if v.co.y < flat * 0.001:
                    v.co.y = flat * 0.001
        img = label_texture(f"{part_id}_label", 3.6, 3.0, p["text"], tex_dir, px=128)
        textured(f"M_{part_id}_Label", img, 0.0, 0.5)
        body.decal((0, flat - 0.01, z0 + h / 2 + 0.3), (3.6, 3.0), f"M_{part_id}_Label", facing="-y")
        for x in xs:  # legs leave the body 1.27 mm apart and splay to the grid
            xb = x / 2
            legs.box_z0(xb, 0, z0 - 1.2, 0.45, 0.4, 1.3, "M_Metal_Tin")
            legs.box_z0((x + xb) / 2, 0, z0 - 1.4, abs(x - xb) + 0.45, 0.4, 0.35, "M_Metal_Tin")
            legs.box_z0(x, 0, -leg_below, 0.45, 0.4, leg_below + z0 - 1.1, "M_Metal_Tin")
        budget = "passive"
    else:  # TO-220, standing, tab at the back
        w, d, h, z0 = 10.0, 4.5, 9.0, 3.5
        body.box_z0(0, 0, z0, w, d, h, "M_Plastic_Black")
        ty = d / 2 - 0.65
        body.box_z0(0, ty, z0, w, 1.3, h + 6.5, "M_Metal_Tin")  # tab runs behind the body and above it
        hz = z0 + h + 3.4
        body.cylinder((0, ty, hz), 1.8, 1.32, "M_Hole", segments=16, rot_deg=(90, 0, 0), smooth=False)
        img = label_texture(f"{part_id}_label", 8.0, 4.0, p["text"], tex_dir, px=256)
        textured(f"M_{part_id}_Label", img, 0.0, 0.5)
        body.decal((0, -d / 2 - 0.01, z0 + h * 0.55), (8.0, 4.0), f"M_{part_id}_Label", facing="-y")
        for x in xs:
            legs.box_z0(x, 0, z0 - 1.5, 1.3, 0.5, 1.6, "M_Metal_Tin")   # wide shoulder
            legs.box_z0(x, 0, -leg_below, 0.8, 0.5, leg_below + z0 - 1.4, "M_Metal_Tin")
        budget = "passive"
    body.build(col, root)
    legs.build(col, root)

    pins = []
    for pid, x in zip(p["pins"], xs):
        make_pin(pid, root, col, (x, 0, -leg_below), direction="down")
        pins.append({"id": pid, "label": PIN_LABEL[pid], "type": _pin_type(pid)})
    cat = "power" if part_id.startswith("regulator") else "basic"
    return root, dict(category=cat, name=p["name"], budget=budget, pins=pins, fidelity="behavioural",
                      properties=dict(p["props"], package=p["pkg"]))
