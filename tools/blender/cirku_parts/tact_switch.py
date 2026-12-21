"""tact_switch family: 6x6 mm and 12x12 mm tactile push buttons.

Seating plane z = 0 = breadboard surface. Legs are bent onto the 2.54 mm grid so the button straddles
the breadboard centre channel: pins at x = ±3.81 mm (along the strips), y = ±3.81 mm (rows e and f, 7.62 mm apart).
Pins 1-2 (y = +3.81) are always connected, pins 3-4 (y = -3.81) are always connected; pressing joins
the two pairs. The plunger/cap is `ctrl_cap` (press, axis z, travel 0.3 mm down), origin at its base.
"""
from .common import MeshBuilder, make_pin, make_root, part_collection

KINDS = {
    "6x6": dict(body=6.0, body_h=3.4, plate=0.3, cap_r=1.75, cap_h=1.6, cap_mat="M_Plastic_Black",
                cap_round=True, standoff=0.2),
    "12x12": dict(body=12.0, body_h=3.6, plate=0.4, cap_r=5.8, cap_h=4.5, cap_mat="M_Plastic_Blue",
                  cap_round=True, stem_r=1.8, stem_h=1.4, standoff=0.2),
}


def build(part_id="button_6x6", kind="6x6", leg_below=6.0):
    p = KINDS[kind]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    b, z0 = p["body"], p["standoff"]

    body = MeshBuilder("body")
    body.box_z0(0, 0, z0, b, b, p["body_h"], "M_Plastic_Black")
    body.box_z0(0, 0, z0 + p["body_h"], b, b, p["plate"], "M_Metal_Steel")
    # four corner nubs on the plate
    for sx in (-1, 1):
        for sy in (-1, 1):
            body.cylinder((sx * b * 0.36, sy * b * 0.36, z0 + p["body_h"] + p["plate"] + 0.15), b * 0.06, 0.3,
                          "M_Plastic_Black", segments=8)
    body.build(col, root)

    # legs: from under the body edge, out and down onto the grid
    legs = MeshBuilder("legs")
    px, py = 3.81, 3.81
    for sx in (-1, 1):
        for sy in (-1, 1):
            x_body = sx * (b / 2 - 0.3)
            legs.box_z0((x_body + sx * px) / 2, sy * py, z0 - 0.2, abs(sx * px - x_body) + 0.7, 0.7, 0.3, "M_Metal_Tin")
            legs.box_z0(sx * px, sy * py, -leg_below, 0.7, 0.3, leg_below + z0 + 0.1, "M_Metal_Tin")
    legs.build(col, root)

    # cap (moves): origin at the plunger base so pressing is a translate on z
    top = z0 + p["body_h"] + p["plate"]
    cap = MeshBuilder("ctrl_cap")
    if "stem_r" in p:
        cap.cylinder((0, 0, top + p["stem_h"] / 2), p["stem_r"], p["stem_h"], "M_Plastic_Black", segments=16)
        cap.cylinder((0, 0, top + p["stem_h"] + p["cap_h"] / 2), p["cap_r"], p["cap_h"], p["cap_mat"], segments=32)
    else:
        cap.cylinder((0, 0, top + p["cap_h"] / 2), p["cap_r"], p["cap_h"], p["cap_mat"], segments=20)
    cap.build(col, root, origin_mm=(0, 0, top), cirku_ctrl="press", axis="z", min=-0.3, max=0.0)

    for pid, (sx, sy) in {"1": (-1, 1), "2": (1, 1), "3": (-1, -1), "4": (1, -1)}.items():
        make_pin(pid, root, col, (sx * px, sy * py, -leg_below), direction="down")
    pins = [{"id": i, "label": i, "type": "passive"} for i in ("1", "2", "3", "4")]
    return root, dict(category="input", name=f"Push button {kind}", budget="passive", pins=pins,
                      fidelity="logic-level",
                      properties={"internal_pairs": [["1", "2"], ["3", "4"]], "bounce_ms": 5})
