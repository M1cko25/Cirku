"""Mega 2560-compatible board: the Uno layout (shared shield headers) plus the extra Mega headers.

101.6 x 53.34 mm. Extra: comm header D14-D21 (top), A8-A15 (bottom) and the 2 x 18 double header
at the right end (5V, D22-D53, GND). No logos (ADR-004). Positions on the 0.1" grid are close
approximations of the open-hardware drawing; check before marking reviewed.
Root origin = PCB underside centre.
"""
import os

from ..common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from ..materials import emit_material, textured
from ..pin_header import add_header
from ..texture2d import Layout
from .uno import _label, _pin_type

W, H, T = 101.6, 53.34, 1.6


def P(x, y):
    return x - W / 2, y - H / 2


TOP_10 = ["SCL", "SDA", "AREF", "GND_3", "D13", "D12", "D11", "D10", "D9", "D8"]
TOP_8 = ["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"]
COMM_8 = ["D14", "D15", "D16", "D17", "D18", "D19", "D20", "D21"]
POWER_8 = ["NC", "IOREF", "RESET", "3V3", "5V", "GND_1", "GND_2", "VIN"]
ANALOG_8 = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7"]
ANALOG_8B = ["A8", "A9", "A10", "A11", "A12", "A13", "A14", "A15"]
HEADERS = [(TOP_10, 0.74, 2.0), (TOP_8, 1.80, 2.0), (COMM_8, 2.60, 2.0),
           (POWER_8, 1.10, 0.1), (ANALOG_8, 2.00, 0.1), (ANALOG_8B, 2.90, 0.1)]
# double header: 18 rows from the top, columns at x = 3.80" (even) and 3.90" (odd)
DOUBLE = [("5V_2", "5V_3")] + [(f"D{22 + 2 * i}", f"D{23 + 2 * i}") for i in range(16)] + [("GND_4", "GND_5")]
COMM_LABEL = {"D14": "TX3 14", "D15": "RX3 15", "D16": "TX2 16", "D17": "RX2 17", "D18": "TX1 18",
              "D19": "RX1 19", "D20": "SDA 20", "D21": "SCL 21"}
MOUNT_HOLES = [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56), (90.17, 50.8), (96.52, 2.54)]
LEDS = {"l13": (27.0, 41.5, "#ffb21a", "L"), "tx": (27.0, 36.5, "#ffd21a", "TX"),
        "rx": (27.0, 34.0, "#ffd21a", "RX"), "power": (75.0, 30.0, "#38e05a", "ON")}


def label(pid):
    if pid in COMM_LABEL:
        return COMM_LABEL[pid]
    if pid.startswith(("5V_", "GND_")):
        return pid.split("_")[0]
    return _label(pid)


def _silk(out_dir):
    lay = Layout((-W / 2, -H / 2, W / 2, H / 2), background="#0f6f8f")
    white = "#f4f4f0"
    for x, y in MOUNT_HOLES:
        lay.disc(*P(x, y), 2.4, "#c9ccce")
        lay.disc(*P(x, y), 1.6, "#101010")
    for pins_, xi, yi in HEADERS:
        for i, pid in enumerate(pins_):
            x, y = P(xi * 25.4 + i * PITCH, yi * 25.4)
            lay.text(x, y - 3.8 if yi > 1 else y + 3.8, label(pid), 0.9, white, rot=90)
    for r, (a, b) in enumerate(DOUBLE):
        y = (1.95 - r * 0.1) * 25.4
        x, yy = P(3.80 * 25.4, y)
        lay.text(x - 3.4, yy, label(a), 0.8, white)
        lay.text(x + PITCH + 3.4, yy, label(b), 0.8, white)
    lay.text(*P(58, 34.0), "MEGA 2560", 4.0, white)
    lay.text(*P(58, 29.5), "compatible", 2.0, white)
    lay.text(*P(41, 44.2), "DIGITAL (PWM~)", 1.5, white)
    lay.text(*P(73, 44.2), "COMMUNICATION", 1.5, white)
    lay.text(*P(35, 9.0), "POWER", 1.4, white)
    lay.text(*P(64, 9.0), "ANALOG IN", 1.4, white)
    for name, (x, y, _c, lb) in LEDS.items():
        lay.text(*P(x + 3.0, y), lb, 1.0, white, align="LEFT")
    return lay.render(os.path.join(out_dir, "mega_silkscreen.png"), 2048)


def build(part_id="mega2560", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board", cirku_mcu="atmega2560")
    img = _silk(tex_dir)
    textured("M_Mega_Silk", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, W, H, T, "M_PCB_Blue")
    pcb.decal((0, 0, T + 0.005), (W, H), "M_Mega_Silk", facing="+z")
    pcb.build(col, root)

    parts = MeshBuilder("components")
    x, y = P(1.8, 38.1)
    parts.box_z0(x, y, T, 16.0, 12.0, 10.9, "M_Metal_Steel")
    parts.box_z0(x - 7.0, y, T + 2.5, 2.2, 8.0, 7.0, "M_Hole")
    x, y = P(5.05, 7.6)
    parts.box_z0(x, y, T, 13.7, 8.9, 10.9, "M_Plastic_Black")
    parts.cylinder((x - 6.9, y, T + 6.3), 3.2, 0.3, "M_Hole", segments=16, rot_deg=(0, 90, 0), smooth=False)
    cx, cy = P(60.0, 22.0)  # ATmega2560 TQFP-100
    parts.box_z0(cx, cy, T, 14.0, 14.0, 1.2, "M_Chip")
    for i in range(25):
        o = (i - 12) * 0.5
        for s in (-1, 1):
            parts.box_z0(cx + o, cy + s * 7.4, T, 0.22, 0.9, 0.3, "M_Metal_Tin")
            parts.box_z0(cx + s * 7.4, cy + o, T, 0.9, 0.22, 0.3, "M_Metal_Tin")
    x, y = P(19.5, 36.5)
    parts.box_z0(x, y, T, 5.0, 5.0, 0.9, "M_Chip")
    x, y = P(44.0, 22.0)
    parts.box_z0(x, y, T, 11.0, 4.6, 3.6, "M_Metal_Steel")
    for xx in (17.5, 23.5):
        x, y = P(xx, 13.0)
        parts.cylinder((x, y, T + 2.9), 3.15, 5.8, "M_Metal_Steel", segments=20)
        parts.cylinder((x, y, T + 5.85), 2.6, 0.1, "M_Plastic_Black", segments=20, smooth=False)
    for (xx, yy) in ((24, 33), (31, 33), (36, 47), (48, 30), (52, 31), (70, 22), (72, 18), (12, 30)):
        x, y = P(xx, yy)
        parts.box_z0(x, y, T, 2.0, 1.25, 0.5, "M_Ceramic_Tan")

    contacts = {}
    for pins_, xi, yi in HEADERS:
        x, y = P(xi * 25.4, yi * 25.4)
        contacts.update(zip(pins_, add_header(parts, (x, y, T), cols=len(pins_), kind="female")))
    # double header: rows along -y, built as 18 x 2 (one call per column keeps the pin order simple)
    for ci, colx in enumerate((3.80, 3.90)):
        x, y = P(colx * 25.4, 1.95 * 25.4)
        ids = [row[ci] for row in DOUBLE]
        pts = []
        parts.box_z0(x, y - 17 * PITCH / 2, T, PITCH, 18 * PITCH, 8.5, "M_Plastic_Black")
        for r, pid in enumerate(ids):
            yy = y - r * PITCH
            parts.quad((x, yy, T + 8.51), (1.0, 1.0), "M_Hole")
            pts.append((x, yy, T + 8.5))
        contacts.update(zip(ids, pts))
    x, y = P(86.0, 26.7)  # ICSP for the 2560 (2 x 3, male)
    icsp = add_header(parts, (x, y, T), cols=3, rows=2, kind="male", axis="y")
    icsp_ids = ["ICSP_MISO", "ICSP_SCK", "ICSP_RESET", "ICSP_5V", "ICSP_MOSI", "ICSP_GND"]
    rx, ry = P(5.5, 49.5)
    parts.box_z0(rx, ry, T, 6.0, 6.0, 3.1, "M_Metal_Steel")
    parts.build(col, root)

    cap = MeshBuilder("ctrl_reset")
    top_z = T + 3.1
    cap.cylinder((rx, ry, top_z + 0.8), 1.75, 1.6, "M_Plastic_Black", segments=16)
    cap.build(col, root, origin_mm=(rx, ry, top_z), cirku_ctrl="press", axis="z", min=-0.3, max=0.0)
    for name, (x, y, lit, _lb) in LEDS.items():
        emit_material(name, lit)
        m = MeshBuilder(f"light_{name}")
        lx, ly = P(x, y)
        m.box_z0(lx, ly, T, 2.0, 1.25, 0.6, f"M_Emit_{name}")
        m.build(col, root, channel="single")

    for pid, c in contacts.items():
        make_pin(pid, root, col, c, direction="up")
    for pid, c in zip(icsp_ids, icsp):
        make_pin(pid, root, col, c, direction="up", pitch_mm=PITCH)
    meta = []
    for pid in list(contacts) + icsp_ids:
        t, v = _pin_type(pid.split("_")[0] if pid.startswith(("5V_", "GND_")) else pid)
        meta.append({"id": pid, "label": label(pid), "type": t, "voltage": v})
    return root, dict(category="boards", name="Mega 2560 compatible", budget="large_board", pins=meta,
                      fidelity="cycle-accurate", properties={"mcu": "atmega2560", "clock_hz": 16000000,
                                                             "builtin_led": "D13"})
