"""pot family: 10 kΩ rotary potentiometer (9 mm, breadboard style) and 3362-style trimmer.

Seating plane z = 0 = breadboard surface; legs point down (pins -Z). Pins: `1`, `wiper`, `3`.
The turning part is a control: rotary `ctrl_knob`, trimmer `ctrl_screw`; rotate about z, 0..270 deg
(trimmer 0..260), origin on the rotation axis at the bushing/body top. A marker line shows the angle.
"""
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import textured
from .texture2d import label_texture


def build_rotary(part_id="pot_rotary_10k", leg_below=6.0, tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    bw, bd, bh, z0 = 9.8, 9.8, 5.0, 0.5
    by = 2.0  # body centre sits behind the leg row
    body = MeshBuilder("body")
    body.box_z0(0, by, z0, bw, bd, bh, "M_Plastic_Blue")
    body.box_z0(0, by, z0 + bh, bw - 0.6, bd - 0.6, 0.5, "M_Metal_Steel")  # metal cover
    top = z0 + bh + 0.5
    body.cylinder((0, by, top + 1.0), 3.5, 2.0, "M_Metal_Brass", segments=20)  # bushing
    img = label_texture("pot_rotary_10k_label", 6.0, 2.4, ["B10K"], tex_dir, bg="#1d4fa8", fg="#f0f0f0", px=128)
    textured("M_Pot_Label", img, 0.0, 0.5)
    body.decal((0, by - bd / 2 - 0.01, z0 + bh / 2), (6.0, 2.4), "M_Pot_Label", facing="-y")
    body.build(col, root)

    legs = MeshBuilder("legs")
    ly = by - bd / 2 + 0.8
    for x in (-PITCH, 0, PITCH):
        legs.box_z0(x, ly, -leg_below, 0.8, 0.3, leg_below + z0 + 0.2, "M_Metal_Tin")
    legs.build(col, root)

    k0 = top + 2.0
    knob = MeshBuilder("ctrl_knob")
    knob.cylinder((0, by, k0 + 4.5), 3.0, 9.0, "M_Metal_Steel", segments=20)
    knob.box((0, by, k0 + 9.01), (4.6, 0.6, 0.05), "M_Hole")  # slot / pointer line
    knob.build(col, root, origin_mm=(0, by, k0), cirku_ctrl="rotate", axis="z", min=0.0, max=270.0, detents=0)

    pins = []
    for pid, x in (("1", -PITCH), ("wiper", 0.0), ("3", PITCH)):
        make_pin(pid, root, col, (x, ly, -leg_below), direction="down")
        pins.append({"id": pid, "label": "W" if pid == "wiper" else pid, "type": "passive"})
    return root, dict(category="input", name="Potentiometer 10 kΩ", budget="passive", pins=pins,
                      fidelity="logic-level", properties={"resistance": 10000, "taper": "linear", "angle_deg": 135})


def build_trimmer(part_id="pot_trimmer_10k", leg_below=6.0, tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")
    s, h, z0 = 6.6, 4.8, 0.3
    body = MeshBuilder("body")
    body.box_z0(0, 0, z0, s, s, h, "M_Plastic_Blue")
    img = label_texture("pot_trimmer_10k_label", 5.0, 2.0, ["103"], tex_dir, bg="#1d4fa8", fg="#f0f0f0", px=128)
    textured("M_Trimmer_Label", img, 0.0, 0.5)
    body.decal((0, -s / 2 - 0.01, z0 + h / 2), (4.0, 1.6), "M_Trimmer_Label", facing="-y")
    body.build(col, root)

    legs = MeshBuilder("legs")
    leg_pos = {"1": (-PITCH, -PITCH / 2), "wiper": (0.0, PITCH / 2), "3": (PITCH, -PITCH / 2)}
    for x, y in leg_pos.values():
        legs.box_z0(x, y, -leg_below, 0.5, 0.5, leg_below + z0 + 0.3, "M_Metal_Tin")
    legs.build(col, root)

    top = z0 + h
    screw = MeshBuilder("ctrl_screw")
    screw.cylinder((0, 0, top + 0.4), 1.6, 0.8, "M_Metal_Brass", segments=16)
    screw.box((0, 0, top + 0.81), (2.6, 0.45, 0.05), "M_Hole")
    screw.build(col, root, origin_mm=(0, 0, top), cirku_ctrl="rotate", axis="z", min=0.0, max=260.0, detents=0)

    pins = []
    for pid, (x, y) in leg_pos.items():
        make_pin(pid, root, col, (x, y, -leg_below), direction="down")
        pins.append({"id": pid, "label": "W" if pid == "wiper" else pid, "type": "passive"})
    return root, dict(category="input", name="Trimmer 10 kΩ", budget="passive", pins=pins,
                      fidelity="logic-level", properties={"resistance": 10000, "taper": "linear", "angle_deg": 130})
