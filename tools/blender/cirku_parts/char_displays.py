"""Wave 4 displays: 16x2 character LCD (bare, and with a PCF8574 I2C backpack), 7-segment displays
(1-digit common cathode, 4-digit TM1637 module).

LCD: the `screen` mesh covers the viewing window with UVs 0..1; the app draws the characters and
backlight into it (props resolution "16x2", kind "char_lcd").
7-segment: one `light_<d><seg>` mesh per segment, each with its own `M_Emit_` material; props
`digit` (0 = leftmost) and `segment` (a..g, dp, colon) tell the app which one to drive.
"""
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import emit_material, textured
from .module import (LEG_BELOW, SPACER, T, Silk, chip, header_down, header_down_y, header_xs, passives, pcb, pin_meta,
                     pins, side_pin, smd_led, trimmer)
from .texture2d import label_texture

LCD_IDS = ["VSS", "VDD", "V0", "RS", "RW", "E", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "A", "K"]
LCD_TYPES = {"VSS": ("gnd", 0), "VDD": ("power", 5), "V0": ("analog", 5), "A": ("power", 5), "K": ("gnd", 0)}


def _lcd_body(col, root, part_id, z0, tex_dir, header=True):
    """1602 module: PCB 80 x 36 at z0, steel frame and screen on top. Returns (header xs, header y, pcb top)."""
    w, d = 80.0, 36.0
    hy = d / 2 - 2.5
    xs = [-40.0 + 8.0 + i * PITCH for i in range(16)]
    silk = Silk(w, d, "M_PCB_Green")
    for (x, y) in ((-w / 2 + 2.5, d / 2 - 2.5), (w / 2 - 2.5, d / 2 - 2.5), (-w / 2 + 2.5, -d / 2 + 2.5), (w / 2 - 2.5, -d / 2 + 2.5)):
        silk.hole(x, y, 1.25)
    for x in xs:
        silk.pad(x, hy)
    silk.text(xs[0], hy - 2.0, "1", 0.9)
    silk.text(xs[-1], hy - 2.0, "16", 0.9)
    top = pcb(col, root, part_id, w, d, silk, tex_dir, z0=z0)
    mb = MeshBuilder("frame")
    fy = -1.5
    mb.box_z0(0, fy, top, 71.3, 26.3, 7.0, "M_Metal_Steel")
    mb.box_z0(0, fy, top + 7.0, 66.0, 19.0, 0.3, "M_Plastic_Black")  # bezel
    for sx in (-1, 1):  # frame tabs
        mb.box_z0(sx * 34.0, fy + 13.4, top - 0.5, 3.0, 1.0, 0.6, "M_Metal_Steel")
    mb.build(col, root)
    scr = MeshBuilder("screen")
    scr.decal((0, fy, top + 7.32), (64.5, 16.4), "M_Screen", facing="+z")
    scr.build(col, root, resolution="16x2", kind="char_lcd", controller="hd44780", char_px="5x8",
              backlight="#3a7bd5", text_color="#e8f0ff")
    return xs, hy, top


def build_lcd(part_id="lcd_1602", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="display")
    xs, hy, top = _lcd_body(col, root, part_id, SPACER, tex_dir)
    mb = MeshBuilder("header")
    contacts = header_down(mb, xs, hy)
    mb.build(col, root)
    pins(col, root, LCD_IDS, contacts)
    meta = pin_meta([(p, *LCD_TYPES.get(p, ("digital", 5))) for p in LCD_IDS])
    return root, dict(category="displays", name="LCD 16x2 character display (HD44780)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"cols": 16, "rows": 2, "backlight": "blue"})


def build_lcd_i2c(part_id="lcd_1602_i2c", tex_dir=None):
    """1602 with a PCF8574 backpack under it. Lies on the backpack; the 4-pin header points -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="display")
    bp_bottom, bp_t, stand = 5.0, T, 8.5  # parts hang 5 mm under the backpack, header 8.5 mm between boards
    lcd_z0 = bp_bottom + bp_t + stand
    xs, hy, top = _lcd_body(col, root, part_id, lcd_z0, tex_dir)
    bw, bd = 41.5, 19.0
    bx = (xs[0] + xs[-1]) / 2
    by = hy - bd / 2 + 1.5
    bsilk = Silk(bw, bd, "M_PCB_Black")
    for i, s in enumerate(("GND", "VCC", "SDA", "SCL")):
        bsilk_y = (1.5 - i) * PITCH
        bsilk.text(bw / 2 - 6.0, bsilk_y, s, 0.9)  # seen from below, layout +x lands on the model -X end
    img = bsilk.lay.render(f"{tex_dir}/{part_id}_backpack.png", 512)
    textured(f"M_{part_id}_Backpack", img, 0.0, 0.45)
    mb = MeshBuilder("backpack")
    mb.box_z0(bx, by, bp_bottom, bw, bd, bp_t, "M_PCB_Black")
    mb.decal((bx, by, bp_bottom - 0.005), (bw, bd), f"M_{part_id}_Backpack", facing="-z")
    # 16-pin header between the two boards
    mb.box_z0(bx, hy, bp_bottom + bp_t, 16 * PITCH, PITCH, stand, "M_Plastic_Black")
    # parts hanging under the backpack
    mb.box_z0(bx - 2.0, by - 2.0, bp_bottom - 1.5, 10.0, 7.5, 1.5, "M_Chip")  # PCF8574
    for i in range(8):
        for s in (-1, 1):
            mb.box_z0(bx - 2.0 + (i - 3.5) * 1.27, by - 2.0 + s * 4.1, bp_bottom - 0.3, 0.4, 0.8, 0.3, "M_Metal_Tin")
    mb.box_z0(bx + 12.0, by - 1.0, 0.0, 9.5, 9.5, bp_bottom, "M_Plastic_Blue")  # contrast trimmer
    mb.box_z0(bx + 6.0, by + 5.5, bp_bottom - 2.5, 2.6, 5.1, 2.5, "M_Plastic_Black")  # backlight jumper
    passives(mb, [(bx - 10.0, by + 4.0), (bx - 10.0, by - 4.0), (bx + 3.0, by - 6.5)], bp_bottom - 0.45)
    # 4-pin header on the -X end, pins pointing -X
    hx = bx - bw / 2
    contacts = []
    ys = [by + (1.5 - i) * PITCH for i in range(4)]
    mb.box((hx - 1.25, by, bp_bottom + bp_t / 2), (2.5, 4 * PITCH, PITCH), "M_Plastic_Black")
    for y in ys:
        mb.box((hx - 4.0, y, bp_bottom + bp_t / 2), (9.0, 0.64, 0.64), "M_Metal_Gold")
        contacts.append((hx - 8.5, y, bp_bottom + bp_t / 2))
    mb.build(col, root)
    ctrl = MeshBuilder("ctrl_contrast")
    ctrl.cylinder((bx + 12.0, by - 1.0, -0.3), 2.0, 0.6, "M_Metal_Brass", segments=12)
    ctrl.build(col, root, origin_mm=(bx + 12.0, by - 1.0, 0.0), cirku_ctrl="rotate", axis="z", min=0.0, max=270.0)
    smd_led(col, root, "power", bx - 14.0, by + 6.0, bp_bottom - 0.6, "#ff3020")
    ids = ["GND", "VCC", "SDA", "SCL"]
    for pid, c in zip(ids, contacts):
        side_pin(col, root, pid, c, "-x")
    meta = pin_meta([("GND", "gnd", 0), ("VCC", "power", 5), ("SDA", "i2c", 5), ("SCL", "i2c", 5)])
    return root, dict(category="displays", name="LCD 16x2 with I2C backpack (PCF8574)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"cols": 16, "rows": 2, "i2c_address": "0x27", "backlight": "blue", "contrast": 50})


# --------------------------------------------------------------------------- 7-segment

SEGS = ("a", "b", "c", "d", "e", "f", "g")


def _digit(col, root, prefix, cx, cy, z, H, color, digit, dp=True):
    """Segments of one digit lying flat (top = +Y). Each segment is its own light_ mesh."""
    W, t = H * 0.55, H * 0.13
    hseg = (W - t, t)
    vseg = (t, H / 2 - t)
    geo = {
        "a": (cx, cy + H / 2 - t / 2, hseg), "g": (cx, cy, hseg), "d": (cx, cy - H / 2 + t / 2, hseg),
        "b": (cx + W / 2 - t / 2, cy + H / 4, vseg), "c": (cx + W / 2 - t / 2, cy - H / 4, vseg),
        "f": (cx - W / 2 + t / 2, cy + H / 4, vseg), "e": (cx - W / 2 + t / 2, cy - H / 4, vseg),
    }
    if dp:
        geo["dp"] = (cx + W / 2 + t * 1.2, cy - H / 2 + t / 2, (t, t))
    for seg, (x, y, (sx, sy)) in geo.items():
        name = f"{prefix}{seg}"
        emit_material(name, color)
        m = MeshBuilder(f"light_{name}")
        m.box_z0(x, y, z, sx * 0.92, sy * 0.92, 0.05, f"M_Emit_{name}")
        m.build(col, root, channel="single", digit=digit, segment=seg)


def build_seg7_1digit(part_id="seg7_1digit", tex_dir=None):
    """0.56" single digit, common cathode (5161AS pinout). Straddles the breadboard channel."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="display")
    w, d, h = 12.6, 19.0, 8.0
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0, w, d, h - 0.2, "M_Plastic_White")
    body.box_z0(0, 0, h - 0.2, w, d, 0.2, "M_Plastic_Black")
    body.build(col, root)
    _digit(col, root, "d0", -0.6, 0.0, h + 0.005, 14.2, "#ff2a1a", 0)
    legs = MeshBuilder("legs")
    xs = header_xs(5)
    contacts = []
    for row_y in (-3 * PITCH, 3 * PITCH):
        for x in xs:
            legs.box_z0(x, row_y, -LEG_BELOW, 0.5, 0.25, LEG_BELOW + 0.5, "M_Metal_Tin")
            contacts.append((x, row_y, -LEG_BELOW))
    legs.build(col, root)
    bottom = ["e", "d", "COM1", "c", "dp"]          # pins 1..5, left to right
    top = ["g", "f", "COM2", "a", "b"]              # pins 10..6, left to right
    ids = bottom + top
    for pid, c in zip(ids, contacts):
        make_pin(pid, root, col, c, direction="down")
    meta = pin_meta([(p, "gnd", 0) if p.startswith("COM") else (p, "digital", 5) for p in ids])
    return root, dict(category="displays", name="7-segment display 1 digit (common cathode)", budget="passive", pins=meta,
                      fidelity="behavioural",
                      properties={"common": "cathode", "digits": 1, "vf": 2.0, "pin_numbers": {
                          "e": 1, "d": 2, "COM1": 3, "c": 4, "dp": 5, "b": 6, "a": 7, "COM2": 8, "f": 9, "g": 10}})


def build_seg7_tm1637(part_id="seg7_4digit_tm1637", tex_dir=None):
    """0.36" 4-digit display with colon on a TM1637 module; 4-pin header down at the -X end."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="display")
    w, d = 42.0, 24.0
    ids = ["CLK", "DIO", "VCC", "GND"]
    hx = -w / 2 + 2.0
    ys = [(1.5 - i) * PITCH for i in range(4)]
    silk = Silk(w, d, "M_PCB_Blue")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.2, y, pid, 0.9, align="LEFT")
    for (x, y) in ((-w / 2 + 2.2, d / 2 - 2.2), (w / 2 - 2.2, d / 2 - 2.2), (-w / 2 + 2.2, -d / 2 + 2.2), (w / 2 - 2.2, -d / 2 + 2.2)):
        silk.hole(x, y, 1.1)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    dx = 3.5
    mb.box_z0(dx, 0, top, 30.0, 14.0, 7.0, "M_Plastic_White")
    mb.box_z0(dx, 0, top + 7.0, 30.0, 14.0, 0.2, "M_Plastic_Black")
    mb.build(col, root)
    z = top + 7.205
    for i, cx in enumerate((-10.8, -3.9, 3.9, 10.8)):
        _digit(col, root, f"d{i}", dx + cx, 0.0, z, 9.1, "#ff2a1a", i, dp=False)
    emit_material("colon", "#ff2a1a")
    m = MeshBuilder("light_colon")
    for y in (1.6, -1.6):
        m.box_z0(dx, y, z, 0.9, 0.9, 0.05, "M_Emit_colon")
    m.build(col, root, channel="single", digit=1, segment="colon")
    pins(col, root, ids, contacts)
    meta = pin_meta([("CLK", "digital", 5), ("DIO", "digital", 5), ("VCC", "power", 5), ("GND", "gnd", 0)])
    return root, dict(category="displays", name="7-segment 4 digit module (TM1637)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"digits": 4, "colon": True, "driver": "tm1637"})


_ = (chip, trimmer, label_texture)
