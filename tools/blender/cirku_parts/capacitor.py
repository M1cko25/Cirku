"""radial_can / disc families: electrolytic and ceramic capacitors (standing, legs down).

Seating plane z = 0 = breadboard surface; pins -Z on the 2.54 mm grid.
Electrolytic: aluminium can with a printed sleeve (UV-wrapped texture, stripe and minus signs on the
negative side, -X). Pins `positive` (+X) and `negative` (-X). Ceramic disc: pins `1`, `2`, code on the front.
"""
import math

from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import textured
from .texture2d import Layout, label_texture

ELECTROLYTIC = {
    "10uf": dict(d=5.0, h=11.0, pitch=2.54, value="10µF", volt="25V"),
    "100uf": dict(d=6.3, h=11.0, pitch=2.54, value="100µF", volt="16V"),
    "1000uf": dict(d=10.0, h=16.0, pitch=5.08, value="1000µF", volt="16V"),
}


def _sleeve(name, d, h, value, volt, tex_dir):
    circ = math.pi * d
    lay = Layout((0, 0, circ, h), background="#1a1a1c")
    # negative stripe centred on u = 0.5 (the -X side)
    sw = circ * 0.2
    lay.rect(circ * 0.5, h / 2, sw, h, "#b9bcc0")
    for i in range(4):
        lay.rect(circ * 0.5, h * (0.18 + i * 0.22), sw * 0.45, max(0.35, h * 0.025), "#1a1a1c")
    # value text on the +X side (u = 0 and u = 1 meet there), reading bottom to top
    for u in (0.0, 1.0):
        lay.text(circ * u + (0.13 * circ if u == 0 else -0.13 * circ), h / 2, value, min(1.6, d * 0.28), "#e6e6e6", rot=90)
    lay.text(circ * 0.78, h / 2, volt, min(1.4, d * 0.24), "#e6e6e6", rot=90)
    lay.text(circ * 0.22, h / 2, "105°C", min(1.2, d * 0.2), "#bdbdbd", rot=90)
    return lay.render(f"{tex_dir}/{name}.png", 256)


def build_electrolytic(part_id="cap_elec_100uf", size="100uf", leg_below=6.0, tex_dir=None):
    p = ELECTROLYTIC[size]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    r, h, z0 = p["d"] / 2, p["h"], 0.5
    img = _sleeve(f"{part_id}_sleeve", p["d"], h, p["value"], p["volt"], tex_dir)
    textured(f"M_{part_id}_Sleeve", img, 0.0, 0.35)

    can = MeshBuilder("body")
    side = can.cylinder((0, 0, z0 + h / 2), r, h, f"M_{part_id}_Sleeve", segments=24, caps=False)
    can.wrap_uv(side, 0, 0, z0, h)
    can.cylinder((0, 0, z0 + h - 0.15), r - 0.25, 0.32, "M_Metal_Steel", segments=24, smooth=False)  # top
    for rot in (0, 90, 45) if p["d"] >= 8 else (0, 90):  # vent score
        can.box((0, 0, z0 + h + 0.02), (p["d"] * 0.7, 0.18, 0.05), "M_Plastic_Grey", rot_deg=(0, 0, rot))
    can.cylinder((0, 0, z0 + 0.15), r - 0.2, 0.3, "M_Rubber", segments=24, smooth=False)  # bottom bung
    can.build(col, root)

    legs = MeshBuilder("legs")
    half = p["pitch"] / 2
    for x in (-half, half):
        legs.cylinder((x, 0, (z0 - leg_below) / 2 + 0.1), 0.3, leg_below + z0 + 0.2, "M_Metal_Tin", segments=6)
    legs.build(col, root)

    make_pin("positive", root, col, (half, 0, -leg_below), direction="down")
    make_pin("negative", root, col, (-half, 0, -leg_below), direction="down")
    pins = [{"id": "positive", "label": "+", "type": "passive"}, {"id": "negative", "label": "-", "type": "passive"}]
    cap_f = {"10uf": 10e-6, "100uf": 100e-6, "1000uf": 1000e-6}[size]
    return root, dict(category="basic", name=f"Electrolytic capacitor {p['value']}", budget="passive", pins=pins,
                      fidelity="behavioural", properties={"capacitance": cap_f, "voltage_max": int(p["volt"][:-1]),
                                                          "polarized": True})


def build_ceramic(part_id="cap_ceramic_100nf", code="104", leg_below=6.0, tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    r, t, z0 = 2.5, 2.2, 2.6
    cz = z0 + r
    disc = MeshBuilder("body")
    disc.cylinder((0, 0, cz), r, t, "M_Cap_Ceramic", segments=20, rot_deg=(90, 0, 0))
    # dipped coating runs down onto the legs
    disc.cylinder((0, 0, z0 + 0.3), 1.6, 1.2, "M_Cap_Ceramic", segments=12, radius2=0.9, rot_deg=(0, 0, 0))
    img = label_texture(f"{part_id}_label", 3.0, 2.0, [code], tex_dir, bg="#d9822b", fg="#2a1a0a", px=128)
    textured(f"M_{part_id}_Label", img, 0.0, 0.55)
    disc.decal((0, -t / 2 - 0.01, cz), (2.6, 1.7), f"M_{part_id}_Label", facing="-y")
    disc.build(col, root)

    legs = MeshBuilder("legs")
    for s in (-1, 1):
        x = s * PITCH / 2
        legs.cylinder((x, 0, (z0 + 0.4 - leg_below) / 2), 0.25, leg_below + z0 + 0.4, "M_Metal_Tin", segments=6)
    legs.build(col, root)

    make_pin("1", root, col, (-PITCH / 2, 0, -leg_below), direction="down")
    make_pin("2", root, col, (PITCH / 2, 0, -leg_below), direction="down")
    pins = [{"id": "1", "label": "1", "type": "passive"}, {"id": "2", "label": "2", "type": "passive"}]
    return root, dict(category="basic", name="Ceramic capacitor 100 nF", budget="passive", pins=pins,
                      fidelity="behavioural", properties={"capacitance": 100e-9, "voltage_max": 50, "polarized": False})
