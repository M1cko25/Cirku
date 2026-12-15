"""Wave 4 inputs: 4x4 membrane keypad, TTP223 touch pad, slide / toggle / 4-way DIP switches,
21-key IR remote.

Keys are `ctrl_` meshes (press, axis z). Many keys share one label texture: each key's top is a decal
whose UVs cover its own cell (MeshBuilder.decal uv_rect).
"""
from .common import PITCH, MeshBuilder, make_empty, make_pin, make_root, part_collection
from .materials import textured
from .module import LEG_BELOW, SPACER, Silk, header_down_y, pcb, pin_meta, pins, side_pin, smd_led
from .texture2d import Layout, label_texture


def _key_sheet(name, labels, colors, tex_dir, cell=12.0, px=512, fg="#f4f4f0", size=None):
    """Grid texture, one cell per key. labels/colors: rows top->bottom. Returns (material, uv_rect(r, c))."""
    rows, cols = len(labels), len(labels[0])
    W, H = cols * cell, rows * cell
    lay = Layout((0, 0, W, H), background="#202020")
    for r in range(rows):
        for c in range(cols):
            cx, cy = (c + 0.5) * cell, H - (r + 0.5) * cell
            lay.rect(cx, cy, cell, cell, colors[r][c])
            s = labels[r][c]
            lay.text(cx, cy, s, size or (cell * 0.5 if len(s) <= 2 else cell * 0.32), fg)
    img = lay.render(f"{tex_dir}/{name}.png", px)
    mat = textured(f"M_{name}", img, 0.0, 0.5).name

    def uv(r, c):
        inset = 0.02
        return (c / cols + inset / cols, 1 - (r + 1) / rows + inset / rows, (c + 1) / cols - inset / cols, 1 - r / rows - inset / rows)
    return mat, uv


# --------------------------------------------------------------------------- 4x4 keypad

KEYS_4X4 = [["1", "2", "3", "A"], ["4", "5", "6", "B"], ["7", "8", "9", "C"], ["*", "0", "#", "D"]]


def _safe(k):
    return {"*": "star", "#": "hash", "+": "plus", "-": "minus"}.get(k, k)


def build_keypad(part_id="keypad_4x4", tex_dir=None):
    """Membrane keypad lying flat; ribbon tail along +Y ends in an 8-way female housing (openings +Y)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    w, d, t = 69.0, 77.0, 0.8
    colors = [["#1d4fa8"] * 3 + ["#b3211b"] for _ in range(3)] + [["#141414", "#1d4fa8", "#141414", "#b3211b"]]
    mat, uv = _key_sheet(f"{part_id}_keys", KEYS_4X4, colors, tex_dir)
    sheet = MeshBuilder("sheet")
    sheet.box_z0(0, 0, 0, w, d, t, "M_Plastic_Black")
    # ribbon tail from the +Y edge
    rw, rl = 8 * PITCH, 85.0
    sheet.box_z0(0, d / 2 + rl / 2, 0, rw, rl, 0.3, "M_Ceramic_Tan")
    hy = d / 2 + rl
    sheet.box((0, hy + 7.0, 1.27), (8 * PITCH, 14.0, PITCH), "M_Plastic_Black")
    contacts = []
    for i in range(8):
        x = (i - 3.5) * PITCH
        sheet.box((x, hy + 14.01, 1.27), (1.0, 0.05, 1.0), "M_Hole")
        contacts.append((x, hy + 14.0, 1.27))
    sheet.build(col, root)
    pitch = 16.0
    for r in range(4):
        for c in range(4):
            k = KEYS_4X4[r][c]
            x, y = (c - 1.5) * pitch, (1.5 - r) * pitch - 3.0
            key = MeshBuilder(f"ctrl_key_{_safe(k)}")
            key.box_z0(x, y, t, 12.0, 12.0, 0.3, "M_Plastic_Black")
            key.decal((x, y, t + 0.305), (12.0, 12.0), mat, facing="+z", uv_rect=uv(r, c))
            key.build(col, root, origin_mm=(x, y, t), cirku_ctrl="press", axis="z", min=-0.2, max=0.0, key=k)
    ids = ["R1", "R2", "R3", "R4", "C1", "C2", "C3", "C4"]
    for pid, cp in zip(ids, contacts):
        side_pin(col, root, pid, cp, "+y")
    meta = pin_meta([(p, "digital", 5) for p in ids])
    return root, dict(category="input", name="Keypad 4x4 membrane", budget="module", pins=meta, fidelity="logic-level",
                      properties={"layout": KEYS_4X4, "rows": ["R1", "R2", "R3", "R4"], "cols": ["C1", "C2", "C3", "C4"]})


# --------------------------------------------------------------------------- TTP223

def build_ttp223(part_id="touch_ttp223", tex_dir=None):
    """Capacitive touch pad module; the pad is `ctrl_pad` (press with zero travel, touch=1)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    w, d = 15.0, 11.0
    ids = ["GND", "IO", "VCC"]
    hx = -w / 2 + 1.5
    ys = [PITCH, 0.0, -PITCH]
    silk = Silk(w, d, "M_PCB_Red")
    for pid, y in zip(ids, ys):
        silk.text(hx + 1.8, y, pid if pid != "IO" else "I/O", 0.8, align="LEFT")
    silk.lay.disc(2.5, 0, 4.6, "#c9ccce")
    silk.lay.disc(2.5, 0, 4.1, "#a3231f")
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    mb.box_z0(6.0, -4.4, top, 2.9, 1.6, 1.0, "M_Chip")  # SOT-23-6
    mb.build(col, root)
    pad = MeshBuilder("ctrl_pad")
    pad.cylinder((2.5, 0, top + 0.02), 4.1, 0.04, "M_PCB_Red", segments=24, smooth=False)
    pad.build(col, root, origin_mm=(2.5, 0, top), cirku_ctrl="press", axis="z", min=0.0, max=0.0, touch=1)
    smd_led(col, root, "out", 6.0, 4.4, top, "#ff3020")
    pins(col, root, ids, contacts)
    meta = pin_meta([("GND", "gnd", 0), ("IO", "digital", 5, "I/O"), ("VCC", "power", 5)])
    return root, dict(category="input", name="Touch sensor (TTP223)", budget="module", pins=meta, fidelity="logic-level",
                      properties={"mode": "momentary", "active": "high", "vcc_range": [2.0, 5.5]})


# --------------------------------------------------------------------------- switches

def build_slide_switch(part_id="switch_slide", tex_dir=None):
    """SPDT slide switch (SS12D00 style), legs on the 2.54 grid. Lever slides on x between 2 detents."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0.3, 8.6, 3.6, 3.5, "M_Plastic_Black")
    body.box_z0(0, 0, 3.8, 8.6, 3.6, 0.25, "M_Metal_Steel")
    body.build(col, root)
    legs = MeshBuilder("legs")
    xs = [-PITCH, 0.0, PITCH]
    for x in xs:
        legs.box_z0(x, 0, -LEG_BELOW, 0.6, 0.3, LEG_BELOW + 0.6, "M_Metal_Tin")
    legs.build(col, root)
    lever = MeshBuilder("ctrl_lever")
    lever.box_z0(0, 0, 4.05, 1.5, 1.5, 3.0, "M_Plastic_Black")
    lever.build(col, root, origin_mm=(0, 0, 4.05), cirku_ctrl="slide", axis="x", min=-1.0, max=1.0, detents=2)
    ids = ["A", "COM", "B"]
    for pid, x in zip(ids, xs):
        make_pin(pid, root, col, (x, 0, -LEG_BELOW), direction="down")
    meta = [{"id": p, "label": p, "type": "passive"} for p in ids]
    return root, dict(category="input", name="Slide switch SPDT", budget="passive", pins=meta, fidelity="logic-level",
                      properties={"positions": {"-1": ["COM", "A"], "1": ["COM", "B"]}})


def build_toggle_switch(part_id="switch_toggle", tex_dir=None):
    """Mini toggle switch (MTS-102 style) standing on its lugs; bat lever tilts +-20 deg about y."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    bw, bd, bh = 13.0, 8.0, 10.0
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0.5, bw, bd, bh, "M_Plastic_Black")
    body.box_z0(0, 0, 0.5 + bh, bw, bd, 0.6, "M_Metal_Steel")
    body.cylinder((0, 0, bh + 1.1 + 4.5), 3.0, 9.0, "M_Metal_Steel", segments=20)  # threaded bushing
    body.cylinder((0, 0, bh + 1.1 + 1.0), 5.0, 1.4, "M_Metal_Steel", segments=6, smooth=False)  # hex nut
    body.build(col, root)
    legs = MeshBuilder("legs")
    xs = [-2 * PITCH, 0.0, 2 * PITCH]
    for x in xs:
        legs.box_z0(x, 0, -LEG_BELOW, 2.0, 0.5, LEG_BELOW + 0.8, "M_Metal_Tin")
    legs.build(col, root)
    pz = bh + 1.1 + 9.0
    lever = MeshBuilder("ctrl_lever")
    lever.cylinder((0, 0, pz + 5.0), 1.0, 10.0, "M_Metal_Steel", segments=12, radius2=1.3)
    lever.build(col, root, origin_mm=(0, 0, pz - 3.0), cirku_ctrl="toggle", axis="y", min=-20.0, max=20.0, detents=2)
    ids = ["A", "COM", "B"]
    for pid, x in zip(ids, xs):
        make_pin(pid, root, col, (x, 0, -LEG_BELOW), direction="down")
    meta = [{"id": p, "label": p, "type": "passive"} for p in ids]
    return root, dict(category="input", name="Toggle switch SPDT", budget="passive", pins=meta, fidelity="logic-level",
                      properties={"positions": {"-20": ["COM", "B"], "20": ["COM", "A"]}, "rating": "6A 125VAC"})


def build_dip_switch(part_id="dip_switch_4", tex_dir=None):
    """4-way DIP switch (DIP-8), straddles the breadboard channel. Sliders move +Y to ON."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    n = 4
    w, d, h = n * PITCH + 0.6, 9.8, 4.0
    img = label_texture(f"{part_id}_top", w, 2.0, ["ON  1  2  3  4"], tex_dir, bg="#b3211b", fg="#f4f4f0", px=256)
    textured(f"M_{part_id}_Top", img, 0.0, 0.5)
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0.5, w, d, h, "M_Plastic_Red")
    body.decal((0, d / 2 - 1.2, 0.5 + h + 0.01), (w, 2.0), f"M_{part_id}_Top", facing="+z")
    xs = [(i - (n - 1) / 2) * PITCH for i in range(n)]
    for x in xs:
        body.box_z0(x, -0.6, 0.5 + h - 0.3, 1.5, 4.0, 0.31, "M_Hole")  # slider slots
    body.build(col, root)
    legs = MeshBuilder("legs")
    contacts = []
    for row_y in (-3.81, 3.81):
        for x in xs:
            legs.box_z0(x, row_y, -LEG_BELOW, 0.5, 0.25, LEG_BELOW + 1.0, "M_Metal_Tin")
            contacts.append((x, row_y, -LEG_BELOW))
    legs.build(col, root)
    for i, x in enumerate(xs, start=1):
        s = MeshBuilder(f"ctrl_sw{i}")
        s.box_z0(x, -1.6, 0.5 + h, 1.2, 1.6, 0.8, "M_Plastic_White")
        s.build(col, root, origin_mm=(x, -1.6, 0.5 + h), cirku_ctrl="slide", axis="y", min=0.0, max=2.0, detents=2)
    ids = ["1", "2", "3", "4", "8", "7", "6", "5"]  # bottom row 1..4, top row 8..5 (DIP numbering)
    for pid, c in zip(ids, contacts):
        make_pin(pid, root, col, c, direction="down")
    meta = [{"id": str(i), "label": str(i), "type": "passive"} for i in range(1, 9)]
    return root, dict(category="input", name="DIP switch 4-way", budget="passive", pins=meta, fidelity="logic-level",
                      properties={"switch_pairs": [["1", "8"], ["2", "7"], ["3", "6"], ["4", "5"]]})


# --------------------------------------------------------------------------- IR remote

REMOTE_KEYS = [  # (label, NEC command) rows top -> bottom
    [("CH-", 0x45), ("CH", 0x46), ("CH+", 0x47)],
    [("|<<", 0x44), (">>|", 0x40), (">||", 0x43)],
    [("-", 0x07), ("+", 0x15), ("EQ", 0x09)],
    [("0", 0x16), ("100+", 0x19), ("200+", 0x0D)],
    [("1", 0x0C), ("2", 0x18), ("3", 0x5E)],
    [("4", 0x08), ("5", 0x1C), ("6", 0x5A)],
    [("7", 0x42), ("8", 0x52), ("9", 0x4A)],
]
_KEY_IDS = {"CH-": "ch_minus", "CH": "ch", "CH+": "ch_plus", "|<<": "prev", ">>|": "next", ">||": "play",
            "-": "vol_minus", "+": "vol_plus", "EQ": "eq", "100+": "100_plus", "200+": "200_plus"}


def build_ir_remote(part_id="ir_remote_21", tex_dir=None):
    """Credit-card style 21-key NEC remote lying flat; IR LED at the +Y end (`sense_ir_tx`)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="input")
    w, d, t = 40.0, 86.0, 6.0
    labels = [[k for k, _ in row] for row in REMOTE_KEYS]
    colors = [["#b3211b"] * 3, ["#1d4fa8"] * 3, ["#1d4fa8"] * 3] + [["#2a2a2a"] * 3 for _ in range(4)]
    mat, uv = _key_sheet(f"{part_id}_keys", labels, colors, tex_dir, cell=10.0, px=512)
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0, w, d, t, "M_Plastic_Black")
    body.box_z0(0, 0, t, w - 2.0, d - 2.0, 0.2, "M_Plastic_Grey")
    body.box((0, d / 2 + 0.6, t / 2), (5.0, 1.2, 3.0), "M_LED_Clear")  # IR window
    body.build(col, root)
    for r, row in enumerate(REMOTE_KEYS):
        for c, (k, code) in enumerate(row):
            x, y = (c - 1) * 11.0, 28.0 - r * 10.2
            key = MeshBuilder(f"ctrl_key_{_KEY_IDS.get(k, k)}")
            key.box_z0(x, y, t + 0.2, 9.0, 8.0, 0.8, "M_Rubber")
            key.decal((x, y, t + 1.005), (9.0, 8.0), mat, facing="+z", uv_rect=uv(r, c))
            key.build(col, root, origin_mm=(x, y, t + 0.2), cirku_ctrl="press", axis="z", min=-0.5, max=0.0,
                      key=k, nec_command=code)
    make_empty("sense_ir_tx", root, col, (0, d / 2 + 1.2, t / 2), (-90, 0, 0), size=0.004, display="CONE",
               kind="ir_tx", fov_deg=40.0, range_m=8.0)
    return root, dict(category="input", name="IR remote 21-key (NEC)", budget="module", pins=[], fidelity="behavioural",
                      properties={"protocol": "NEC", "address": 0x00,
                                  "keys": {k: code for row in REMOTE_KEYS for k, code in row}})


_ = (SPACER,)
