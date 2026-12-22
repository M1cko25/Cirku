"""Wave 4 power: MB102 breadboard power supply, LM2596 buck converter, 9 V battery with snap,
2xAA holder, 18650 cell holder.

MB102 pins sit exactly on the breadboard power rails (breadboard.RAIL_Y) so it plugs onto either end
of an 830 / 400 board. Batteries carry `properties.v_nominal` and a capacity for the power model.
"""
import math
import os

from .breadboard import RAIL_Y
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import emit_material, textured
from .module import LEG_BELOW, SPACER, T, Silk, chip, passives, pcb, pin_meta, side_pin, smd_led, trimmer, wire_leads
from .texture2d import label_texture


def build_mb102(part_id="psu_mb102", tex_dir=None):
    """Breadboard PSU lying across the breadboard (long side along Y). Each side has a jumper (3.3 V / OFF / 5 V)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    w, d = 33.0, 53.0
    px = -w / 2 + 3.0  # rail pins column
    silk = Silk(w, d, "M_PCB_Green")
    for side, sy in (("A", 1), ("B", -1)):
        silk.text(4.0, sy * 17.0, "5V  OFF  3.3V", 0.9)
    silk.text(px + 2.0, RAIL_Y["top_pos"], "+", 1.4)
    silk.text(px + 2.0, RAIL_Y["top_neg"], "-", 1.4)
    silk.text(px + 2.0, RAIL_Y["bottom_pos"], "+", 1.4)
    silk.text(px + 2.0, RAIL_Y["bottom_neg"], "-", 1.4)
    silk.text(8.0, 0.0, "MB102", 1.4)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    rail_pts = {}
    for key in ("top_pos", "top_neg", "bottom_pos", "bottom_neg"):
        y = RAIL_Y[key]
        mb.box_z0(px, y, 0, PITCH, PITCH, SPACER, "M_Plastic_Black")
        mb.box_z0(px, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + SPACER + T + 1.0, "M_Metal_Gold")
        rail_pts[key] = (px, y, -LEG_BELOW)
    # DC barrel jack at +X end (opening +X), USB-A next to it
    jx = w / 2 - 7.0
    mb.box_z0(jx, 8.0, top, 14.0, 9.0, 11.0, "M_Plastic_Black")
    mb.cylinder((w / 2 + 0.01, 8.0, top + 6.0), 3.2, 0.05, "M_Hole", segments=16, rot_deg=(0, 90, 0), smooth=False)
    mb.box_z0(w / 2 - 7.0, -8.0, top, 14.0, 13.0, 6.0, "M_Metal_Steel")
    mb.box((w / 2 + 0.01, -8.0, top + 3.0), (0.05, 11.0, 4.0), "M_Hole")
    for sy in (1, -1):  # voltage regulators (AMS1117) and output jumpers
        mb.box_z0(-2.0, sy * 9.0, top, 6.5, 3.5, 1.6, "M_Chip")
        mb.box_z0(4.0, sy * 21.5, top, 3 * PITCH, PITCH, 2.5, "M_Plastic_Black")
    for (cx, cy) in ((-8.0, 3.0), (-8.0, -3.0)):
        mb.cylinder((cx, cy, top + 3.0), 2.5, 6.0, "M_Cap_Blue", segments=16)
    passives(mb, [(0.0, 3.0), (0.0, -3.0), (-4.0, 0.0)], top)
    mb.build(col, root)
    btn = MeshBuilder("ctrl_power")
    btn.box_z0(w / 2 - 6.0, 21.0, top, 7.0, 7.0, 5.0, "M_Plastic_Black")
    btn.cylinder((w / 2 - 6.0, 21.0, top + 6.0), 2.5, 2.0, "M_Plastic_White", segments=12)
    btn.build(col, root, origin_mm=(w / 2 - 6.0, 21.0, top), cirku_ctrl="toggle", axis="z", min=-1.0, max=0.0, latching=1)
    for sy, name in ((1, "A"), (-1, "B")):
        j = MeshBuilder(f"ctrl_jumper_{name.lower()}")
        j.box_z0(4.0 - PITCH / 2, sy * 21.5, top + 2.5, 2 * PITCH, 2.5, 6.0, "M_Plastic_Red")
        j.build(col, root, origin_mm=(4.0, sy * 21.5, top + 2.5), cirku_ctrl="slide", axis="x", min=-PITCH / 2, max=PITCH / 2,
                detents=2, positions="5V,3.3V")
    smd_led(col, root, "power", -10.0, 21.0, top, "#38e05a")
    names = {"top_pos": "VOUT_A", "top_neg": "GND_A", "bottom_pos": "VOUT_B", "bottom_neg": "GND_B"}
    for key, pid in names.items():
        make_pin(pid, root, col, rail_pts[key], direction="down")
    side_pin(col, root, "DC_IN", (w / 2, 8.0, top + 6.0), "+x")
    meta = pin_meta([("VOUT_A", "power", 5), ("GND_A", "gnd", 0), ("VOUT_B", "power", 5), ("GND_B", "gnd", 0),
                     ("DC_IN", "power", 12, "DC jack 6.5-12 V")])
    return root, dict(category="power", name="Breadboard power supply (MB102)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"vin_range": [6.5, 12], "outputs": [3.3, 5.0], "i_max_a": 0.7})


def build_lm2596(part_id="buck_lm2596", tex_dir=None):
    """LM2596 adjustable buck module; IN+/IN- and OUT+/OUT- solder pads (pins up), multi-turn trimmer sets Vout."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    w, d = 43.0, 21.0
    silk = Silk(w, d, "M_PCB_Blue")
    pads = {"IN_P": (-w / 2 + 2.5, d / 2 - 2.5), "IN_N": (-w / 2 + 2.5, -d / 2 + 2.5),
            "OUT_P": (w / 2 - 2.5, d / 2 - 2.5), "OUT_N": (w / 2 - 2.5, -d / 2 + 2.5)}
    lbl = {"IN_P": "IN+", "IN_N": "IN-", "OUT_P": "OUT+", "OUT_N": "OUT-"}
    for k, (x, y) in pads.items():
        silk.lay.disc(x, y, 1.9, "#c9ccce")
        silk.lay.disc(x, y, 0.8, "#101010")
        silk.text(x + (4.0 if x < 0 else -4.0), y, lbl[k], 1.0)
    top = pcb(col, root, part_id, w, d, silk, tex_dir, z0=0.0)
    mb = MeshBuilder("components")
    mb.cylinder((-11.0, 2.0, top + 4.0), 4.0, 8.0, "M_Cap_Blue", segments=20)  # input cap
    mb.cylinder((13.0, 3.0, top + 4.0), 4.0, 8.0, "M_Cap_Blue", segments=20)  # output cap
    for cx, cy in ((-11.0, 2.0), (13.0, 3.0)):
        mb.cylinder((cx, cy, top + 8.01), 3.4, 0.04, "M_Metal_Steel", segments=20, smooth=False)
    mb.box_z0(1.0, 3.0, top, 12.0, 12.0, 7.0, "M_Plastic_Grey")  # inductor
    mb.cylinder((1.0, 3.0, top + 7.01), 3.0, 0.04, "M_Metal_Brass", segments=16, smooth=False)
    mb.box_z0(-3.0, -6.0, top, 10.0, 9.0, 4.5, "M_Chip")  # LM2596 (TO-263)
    mb.box_z0(-3.0, -1.2, top, 8.0, 1.0, 0.4, "M_Metal_Tin")
    mb.box_z0(6.0, -6.0, top, 5.0, 3.0, 2.5, "M_Chip")  # schottky
    trimmer(col, root, mb, "vout", 16.0, -5.5, top, size=9.5)
    mb.build(col, root)
    smd_led(col, root, "power", -17.0, 0.0, top, "#ff3020")
    for k, (x, y) in pads.items():
        make_pin(k, root, col, (x, y, top), direction="up")
    meta = pin_meta([("IN_P", "power", 40, "IN+"), ("IN_N", "gnd", 0, "IN-"), ("OUT_P", "power", 5, "OUT+"),
                     ("OUT_N", "gnd", 0, "OUT-")])
    return root, dict(category="power", name="Buck converter LM2596 (adjustable)", budget="module", pins=meta,
                      fidelity="behavioural",
                      properties={"vin_range": [4.5, 40], "vout_range": [1.25, 35], "vout": 5, "i_max_a": 3.0, "efficiency": 0.85,
                                  "dropout_v": 1.5})


def _wrap(part_id, w, h, lines, tex_dir, bg, fg="#f2f2ee"):
    img = label_texture(f"{part_id}_label", w, h, lines, tex_dir, bg=bg, fg=fg, px=256)
    return textured(f"M_{part_id}_Label", img, 0.0, 0.4).name


def build_battery_9v(part_id="battery_9v", tex_dir=None):
    """9 V block standing up, snap clip on the terminals, red/black leads leaving -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    bw, bd, bh = 26.5, 17.5, 48.5
    mat = _wrap(part_id, bw, bh - 4.0, ["9V", "ALKALINE"], tex_dir, "#202020")
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, bw, bd, bh, "M_Plastic_Black")
    mb.decal((0, -bd / 2 - 0.01, bh / 2), (bw, bh - 4.0), mat, facing="-y")
    mb.decal((0, bd / 2 + 0.01, bh / 2), (bw, bh - 4.0), mat, facing="+y")
    mb.box_z0(0, 0, bh, bw - 1.0, bd - 1.0, 6.0, "M_Plastic_Black")  # snap clip
    mb.box_z0(0, 0, bh + 6.0, 10.0, bd - 4.0, 2.0, "M_Plastic_Black")
    tips = wire_leads(mb, -bw / 2, 0, bh + 3.0, 50.0, gap=2.0)
    mb.build(col, root)
    for pid, c in zip(("positive", "negative"), tips):
        side_pin(col, root, pid, c, "-x")
    meta = pin_meta([("positive", "power", 9, "+ (red)"), ("negative", "gnd", 0, "- (black)")])
    return root, dict(category="power", name="9 V battery with snap", budget="passive", pins=meta, fidelity="behavioural",
                      properties={"v_nominal": 9.0, "capacity_mah": 500, "r_internal_ohm": 1.5})


def _cell(mb, x0, y, z, L, r, wrap_mat, cap_len=1.2, axis_flip=False):
    mb.cylinder((x0, y, z), r, L - cap_len, wrap_mat, segments=24, rot_deg=(0, 90, 0))
    s = -1 if axis_flip else 1
    mb.cylinder((x0 + s * (L / 2), y, z), r * 0.35, cap_len, "M_Metal_Steel", segments=12, rot_deg=(0, 90, 0))


def build_aa_holder(part_id="battery_aa_2x", tex_dir=None):
    """2xAA open holder lying flat with two cells; leads leave -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    L, W, H = 58.0, 32.0, 15.5
    mat = _wrap(part_id, 20.0, 9.0, ["AA 1.5V"], tex_dir, "#2b6fc0")
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, L, W, 1.5, "M_Plastic_Black")
    for sx in (-1, 1):
        mb.box_z0(sx * (L / 2 - 1.0), 0, 1.5, 2.0, W, H - 1.5, "M_Plastic_Black")
    for sy in (-1, 1):
        mb.box_z0(0, sy * (W / 2 - 0.6), 1.5, L, 1.2, 7.0, "M_Plastic_Black")
    for i, y in enumerate((-7.5, 7.5)):
        _cell(mb, 0, y, 1.5 + 7.25, 50.5, 7.25, "M_Battery_Wrap", axis_flip=bool(i))
        mb.decal((0, y, 1.5 + 14.51), (20.0, 9.0), mat, facing="+z")
    tips = wire_leads(mb, -L / 2, 0, 4.0, 60.0, gap=2.0)
    mb.build(col, root)
    for pid, c in zip(("positive", "negative"), tips):
        side_pin(col, root, pid, c, "-x")
    meta = pin_meta([("positive", "power", 3, "+ (red)"), ("negative", "gnd", 0, "- (black)")])
    return root, dict(category="power", name="2xAA battery holder (3 V)", budget="passive", pins=meta, fidelity="behavioural",
                      properties={"cells": 2, "v_nominal": 3.0, "capacity_mah": 2500, "r_internal_ohm": 0.3})


def build_18650_holder(part_id="battery_18650", tex_dir=None):
    """1x18650 holder with a cell; leads leave -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    L, W, H = 77.0, 21.0, 18.5
    mat = _wrap(part_id, 30.0, 10.0, ["18650", "3.7V Li-ion"], tex_dir, "#2b6fc0")
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, L, W, 1.5, "M_Plastic_Black")
    for sx in (-1, 1):
        mb.box_z0(sx * (L / 2 - 1.0), 0, 1.5, 2.0, W, H - 1.5, "M_Plastic_Black")
    for sy in (-1, 1):
        mb.box_z0(0, sy * (W / 2 - 0.6), 1.5, L, 1.2, 8.0, "M_Plastic_Black")
    _cell(mb, 0, 0, 1.5 + 9.0, 65.0, 9.0, "M_Battery_Wrap")
    mb.decal((0, 0, 1.5 + 18.01), (30.0, 10.0), mat, facing="+z")
    tips = wire_leads(mb, -L / 2, 0, 4.0, 60.0, gap=2.0)
    mb.build(col, root)
    for pid, c in zip(("positive", "negative"), tips):
        side_pin(col, root, pid, c, "-x")
    meta = pin_meta([("positive", "power", 3.7, "+ (red)"), ("negative", "gnd", 0, "- (black)")])
    return root, dict(category="power", name="18650 Li-ion cell with holder", budget="passive", pins=meta,
                      fidelity="behavioural",
                      properties={"cells": 1, "v_nominal": 3.7, "v_full": 4.2, "v_empty": 3.0, "capacity_mah": 2600,
                                  "r_internal_ohm": 0.05})


_ = (chip,)


# --------------------------------------------------------------------------- bench supply (step 3.11)

def build_bench_psu(part_id="bench_psu", tex_dir=None):
    """Lab bench supply 0-30 V / 0-5 A (Bench Power Supply v1). Front panel faces -Y.

    The app draws the two red 7-segment readouts on `screen_v` / `screen_a` (live V and A while
    running, set values when stopped), lights `light_cv` / `light_cc` / `light_output`, turns
    `ctrl_voltage` / `ctrl_current` with the mouse wheel and presses `ctrl_output`.
    Binding posts + (red), - (black), GND/earth (green); wires attach to their tips.
    """
    from .materials import principled
    from .texture2d import Layout

    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="power")
    W, D, H = 260.0, 160.0, 120.0
    fy = -D / 2  # front face
    principled("M_Plastic_Green", "#1f8a3c", 0.0, 0.45)
    principled("M_Panel_Dark", "#232528", 0.0, 0.55)

    # Front panel artwork (layout x = model x, layout y = model z).
    lay = Layout((-W / 2, 0, W / 2, H), background="#26282b")
    ink = "#e6e6e2"
    lay.text(-W / 2 + 8, H - 7, "DC POWER SUPPLY  0-30V  0-5A", 4.2, ink, align="LEFT")
    lay.text(-8, 92, "V", 9.0, ink)
    lay.text(-8, 56, "A", 9.0, ink)
    for x, s in ((-85, "VOLTAGE"), (-35, "CURRENT")):
        lay.text(x, 7, s, 4.2, ink)
        for k in range(11):  # scale ticks around the knob
            a = math.radians(225 - k * 27)
            lay.line(x + 13.5 * math.cos(a), 26 + 13.5 * math.sin(a), x + 15.5 * math.cos(a), 26 + 15.5 * math.sin(a), 0.8, ink)
    lay.text(30, 90, "CV", 4.2, ink)
    lay.text(50, 90, "CC", 4.2, ink)
    lay.text(40, 50, "OUTPUT", 4.2, ink)
    lay.text(105, 82, "POWER", 4.2, ink)
    lay.text(30, 40, "+", 7.0, "#ff5a4a")
    lay.text(60, 40, "-", 7.0, ink)
    lay.text(95, 40, "GND", 4.2, "#5ad67a")
    panel_img = lay.render(os.path.join(tex_dir, f"{part_id}_panel.png"), 1024)
    panel_mat = textured(f"M_{part_id}_Panel", panel_img, 0.0, 0.5).name

    body = MeshBuilder("body")
    body.box_z0(0, 0, 4.0, W, D, H - 4.0, "M_Plastic_Grey")  # cover
    body.box_z0(0, fy + 2.0, 0.0, W + 2.0, 4.0, H + 2.0, "M_Panel_Dark")  # front bezel
    body.decal((0, fy - 0.01, H / 2), (W, H), panel_mat, facing="-y")
    for sx in (-1, 1):  # feet
        for sy in (-1, 1):
            body.cylinder((sx * (W / 2 - 20), sy * (D / 2 - 20), 2.0), 8.0, 4.0, "M_Rubber", segments=16)
    # mains cord leaving the back (not simulated)
    body.cylinder((60.0, D / 2 + 30.0, 20.0), 3.5, 60.0, "M_Wire_Black", segments=12, rot_deg=(90, 0, 0))
    body.box((60.0, D / 2 + 2.0, 20.0), (16.0, 4.0, 12.0), "M_Plastic_Black")
    # display windows (black bezels, the lit area is the screen_ mesh in front)
    for z in (92.0, 56.0):
        body.box((-60.0, fy - 0.6, z), (92.0, 1.2, 30.0), "M_Chip")
    # power rocker switch (not interactive: mains is not simulated)
    body.box((105.0, fy - 1.0, 98.0), (16.0, 2.0, 22.0), "M_Plastic_Black")
    body.box((105.0, fy - 3.0, 101.0), (12.0, 3.0, 8.0), "M_Plastic_Red")
    # LED bezels
    for x in (30.0, 50.0):
        body.cylinder((x, fy - 0.5, 98.0), 3.6, 1.0, "M_Metal_Steel", segments=16, rot_deg=(90, 0, 0))
    body.build(col, root)

    for tag, z, text in (("v", 92.0, "05.00"), ("a", 56.0, "1.000")):
        img = label_texture(f"{part_id}_screen_{tag}", 84.0, 24.0, [text], tex_dir, bg="#120404", fg="#ff2a1a", px=256)
        mat = textured(f"M_{part_id}_Screen_{tag.upper()}", img, 0.0, 0.2).name
        scr = MeshBuilder(f"screen_{tag}")
        scr.decal((-60.0, fy - 1.25, z), (84.0, 24.0), mat, facing="-y")
        scr.build(col, root, kind="seg7", digits=4, color="#ff2a1a", quantity="voltage" if tag == "v" else "current")

    # CV (green) / CC (red) indicator LEDs and the OUTPUT button light
    for name, x, lit in (("cv", 30.0, "#22c55e"), ("cc", 50.0, "#ff2a1a")):
        emit_material(name, lit)
        m = MeshBuilder(f"light_{name}")
        m.cylinder((x, fy - 1.5, 98.0), 2.5, 1.2, f"M_Emit_{name}", segments=16, rot_deg=(90, 0, 0))
        m.build(col, root, channel="single")

    # knobs: rotate about the panel normal (Blender Y), 270 degrees of travel
    for name, x in (("voltage", -85.0), ("current", -35.0)):
        k = MeshBuilder(f"ctrl_{name}")
        k.cylinder((x, fy - 2.0, 26.0), 11.5, 4.0, "M_Plastic_Black", segments=32, rot_deg=(90, 0, 0))
        k.cylinder((x, fy - 10.0, 26.0), 9.5, 12.0, "M_Plastic_Black", segments=32, rot_deg=(90, 0, 0))
        k.box((x, fy - 16.05, 26.0 + 5.0), (1.4, 0.1, 8.0), "M_Plastic_White")  # pointer
        k.build(col, root, origin_mm=(x, fy, 26.0), cirku_ctrl="rotate", axis="y", min=-135.0, max=135.0)

    # OUTPUT push button with its light
    btn = MeshBuilder("ctrl_output")
    btn.box((40.0, fy - 3.0, 62.0), (22.0, 6.0, 12.0), "M_Plastic_Grey")
    btn.build(col, root, origin_mm=(40.0, fy, 62.0), cirku_ctrl="press", axis="y", min=0.0, max=1.5, latching=1)
    emit_material("output", "#ffb020")
    lm = MeshBuilder("light_output")
    lm.box((40.0, fy - 6.05, 62.0), (14.0, 0.1, 3.0), "M_Emit_output")
    lm.build(col, root, channel="single")

    # binding posts: nut, body, tip; the wire attaches at the tip (pin points out of the panel)
    posts = MeshBuilder("posts")
    for pid, x, mat in (("positive", 30.0, "M_Plastic_Red"), ("negative", 60.0, "M_Plastic_Black"),
                        ("earth", 95.0, "M_Plastic_Green")):
        posts.cylinder((x, fy - 2.0, 24.0), 7.0, 4.0, "M_Metal_Brass", segments=6, rot_deg=(90, 0, 0), smooth=False)
        posts.cylinder((x, fy - 11.0, 24.0), 5.5, 14.0, mat, segments=20, rot_deg=(90, 0, 0))
        posts.cylinder((x, fy - 20.0, 24.0), 2.0, 4.0, "M_Metal_Brass", segments=12, rot_deg=(90, 0, 0))
    posts.build(col, root)
    for pid, x in (("positive", 30.0), ("negative", 60.0), ("earth", 95.0)):
        side_pin(col, root, pid, (x, fy - 22.0, 24.0), "-y")

    meta = pin_meta([("positive", "power", 30, "+ (red)"), ("negative", "gnd", 0, "- (black)"),
                     ("earth", "gnd", 0, "GND / earth (green)")])
    return root, dict(category="power", name="Bench power supply (0\u201330 V, 0\u20135 A)", budget="module", pins=meta,
                      fidelity="behavioural",
                      properties={"v_set": 5.0, "i_limit": 1.0, "output_on": True, "v_max": 30.0, "i_max": 5.0})
