"""radial_led family: 3 mm / 5 mm through-hole LED.

Seating plane (z = 0) = breadboard surface. Legs go below to the pin tips; pins point -Z (into the hole).
Lens colour is the shared material M_LED_Lens (recoloured at runtime from the part's `color`).
The die is `light_die` with M_Emit_die (dark until the simulation drives it).
"""
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import emit_material

SIZES = {
    # body radius, flange radius, body height (cylinder part), standoff above the board
    "5mm": dict(r=2.5, rf=2.9, h=6.0, flange=1.0, standoff=2.0),
    "3mm": dict(r=1.5, rf=1.85, h=3.6, flange=0.8, standoff=2.0),
}


def build(part_id="led_5mm", size="5mm", leg_below=6.0, lit_color="#ff2a1a"):
    p = SIZES[size]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    z0 = p["standoff"]

    lens = MeshBuilder("lens")
    # flange with the cathode flat (on -X side)
    fl = lens.cylinder((0, 0, z0 + p["flange"] / 2), p["rf"], p["flange"], "M_LED_Lens", segments=24)
    flat_x = -(p["r"] + 0.15)
    for f in fl:
        for v in f.verts:
            if v.co.x < flat_x * 0.001:
                v.co.x = flat_x * 0.001
    lens.cylinder((0, 0, z0 + p["flange"] + p["h"] / 2), p["r"], p["h"], "M_LED_Lens", segments=24, caps=False)
    lens.hemisphere((0, 0, z0 + p["flange"] + p["h"]), p["r"], "M_LED_Lens", u=24, v=6)
    lens.build(col, root)

    # legs: anode (+X, longer inside, with a small kink look) and cathode (-X)
    legs = MeshBuilder("legs")
    a, k = PITCH / 2, -PITCH / 2
    for x in (a, k):
        legs.box_z0(x, 0, -leg_below, 0.5, 0.5, leg_below + z0 + 0.5, "M_Metal_Tin")
    # internal anvil/post shapes (visible through the lens)
    legs.box_z0(k * 0.55, 0, z0 + 0.5, 0.9, 0.4, 2.2, "M_Metal_Steel")
    legs.box_z0(a * 0.55, 0, z0 + 0.5, 0.4, 0.4, 2.6, "M_Metal_Steel")
    legs.build(col, root)

    # die: small glowing block on top of the cathode anvil
    emit_material("die", lit_color)
    die = MeshBuilder("light_die")
    die.box((k * 0.45, 0, z0 + 2.9), (0.5, 0.5, 0.3), "M_Emit_die")
    die.build(col, root, channel="single")

    make_pin("anode", root, col, (a, 0, -leg_below), direction="down")
    make_pin("cathode", root, col, (k, 0, -leg_below), direction="down")
    pins = [
        {"id": "anode", "label": "A (+)", "type": "passive"},
        {"id": "cathode", "label": "K (-)", "type": "passive"},
    ]
    return root, dict(category="basic", name=f"LED {size}", budget="passive", pins=pins,
                      fidelity="logic-level", properties={"color": "red", "forward_voltage": 2.0, "max_current_ma": 20})


RGB_LEGS = [("red", -1.5 * PITCH), ("common", -0.5 * PITCH), ("green", 0.5 * PITCH), ("blue", 1.5 * PITCH)]


def build_rgb(part_id="rgb_led_cc", common="cathode", leg_below=6.0):
    """5 mm diffused RGB LED, 4 legs in a row (R, common, G, B). Common anode and common cathode
    share the model; `common` goes to part.json. Dies: light_r, light_g, light_b."""
    p = SIZES["5mm"]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    z0 = p["standoff"]

    lens = MeshBuilder("lens")
    fl = lens.cylinder((0, 0, z0 + p["flange"] / 2), p["rf"], p["flange"], "M_LED_Diffused", segments=24)
    flat_x = -(p["r"] + 0.15)
    for f in fl:
        for v in f.verts:
            if v.co.x < flat_x * 0.001:
                v.co.x = flat_x * 0.001
    lens.cylinder((0, 0, z0 + p["flange"] + p["h"] / 2), p["r"], p["h"], "M_LED_Diffused", segments=24, caps=False)
    lens.hemisphere((0, 0, z0 + p["flange"] + p["h"]), p["r"], "M_LED_Diffused", u=24, v=6)
    lens.build(col, root)

    legs = MeshBuilder("legs")
    for pid, x in RGB_LEGS:
        # legs leave the body 1.0 mm apart and splay to the 2.54 mm grid just under the flange
        xb = x * 0.4
        legs.box_z0(xb, 0, z0 - 0.6, 0.45, 0.45, 2.6, "M_Metal_Tin")
        legs.box_z0((xb + x) / 2, 0, z0 - 0.8, abs(x - xb) + 0.45, 0.45, 0.4, "M_Metal_Tin")
        legs.box_z0(x, 0, -leg_below, 0.45, 0.45, leg_below + z0 - 0.4, "M_Metal_Tin")
    legs.box_z0(0, 0, z0 + 1.0, 1.6, 0.5, 1.2, "M_Metal_Steel")  # common anvil
    legs.build(col, root)

    for ch, x, lit in (("r", -0.45, "#ff2a1a"), ("g", 0.0, "#2aff4a"), ("b", 0.45, "#2a6aff")):
        emit_material(ch, lit)
        die = MeshBuilder(f"light_{ch}")
        die.box((x, 0, z0 + 2.4), (0.35, 0.35, 0.25), f"M_Emit_{ch}")
        die.build(col, root, channel=ch)

    for pid, x in RGB_LEGS:
        make_pin(pid, root, col, (x, 0, -leg_below), direction="down")
    pins = [{"id": pid, "label": {"red": "R", "green": "G", "blue": "B"}.get(pid, "COM"), "type": "passive"}
            for pid, _x in RGB_LEGS]
    name = f"RGB LED 5mm common {common}"
    return root, dict(category="basic", name=name, budget="passive", pins=pins, fidelity="logic-level",
                      properties={"common": common, "forward_voltage": {"r": 2.0, "g": 3.0, "b": 3.0}})
