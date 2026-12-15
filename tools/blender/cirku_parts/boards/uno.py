"""Uno R3-compatible board (approach C: scripted hero board, refined by hand later).

No logos or brand wordmarks (ADR-004): silkscreen says "UNO R3 compatible".
Dimensions: 68.58 x 53.34 x 1.6 mm PCB. Header positions follow the standard Uno shield layout
on the 0.1" grid (D7/D8 0.16" gap). Component positions are close approximations and should be
checked against the official open-hardware drawing before the model is marked reviewed.
Root origin = PCB underside centre. Arduino drawing origin (lower-left corner) is at (-34.29, -26.67).
"""
import os

from ..common import PITCH, MeshBuilder, make_pin, make_root, part_collection, planar_uv
from ..materials import emit_material, textured
from ..pin_header import add_header
from ..texture2d import Layout

W, H, T = 68.58, 53.34, 1.6
OX, OY = -W / 2, -H / 2  # drawing origin -> centred


def P(x, y):
    """Arduino-drawing mm (from lower-left) -> part-local mm."""
    return x + OX, y + OY


TOP_10 = ["SCL", "SDA", "AREF", "GND_3", "D13", "D12", "D11", "D10", "D9", "D8"]
TOP_8 = ["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"]
POWER_8 = ["NC", "IOREF", "RESET", "3V3", "5V", "GND_1", "GND_2", "VIN"]
ANALOG_6 = ["A0", "A1", "A2", "A3", "A4", "A5"]
ICSP = ["ICSP_MISO", "ICSP_5V", "ICSP_SCK", "ICSP_MOSI", "ICSP_RESET", "ICSP_GND"]

HEADERS = [  # (pin ids, x of first pin in inches, y in inches)
    (TOP_10, 0.74, 2.0),
    (TOP_8, 1.80, 2.0),
    (POWER_8, 1.10, 0.1),
    (ANALOG_6, 2.00, 0.1),
]
MOUNT_HOLES = [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]
LEDS = {  # name: (drawing x, y, lit colour, label)
    "l13": (27.0, 41.5, "#ffb21a", "L"),
    "tx": (27.0, 36.5, "#ffd21a", "TX"),
    "rx": (27.0, 34.0, "#ffd21a", "RX"),
    "power": (58.5, 37.5, "#38e05a", "ON"),
}


def _label(pid):
    return {"GND_1": "GND", "GND_2": "GND", "GND_3": "GND", "D0": "RX 0", "D1": "TX 1",
            "D3": "~3", "D5": "~5", "D6": "~6", "D9": "~9", "D10": "~10", "D11": "~11"}.get(pid, pid.lstrip("D") if pid[0] == "D" and pid[1:].isdigit() else pid)


def _pin_type(pid):
    if pid.startswith("GND") or pid == "ICSP_GND":
        return "gnd", 0
    if pid in ("5V", "VIN", "IOREF", "ICSP_5V"):
        return "power", 5 if pid != "VIN" else 9
    if pid == "3V3":
        return "power", 3.3
    if pid in ("SCL", "SDA"):
        return "i2c", 5
    if pid.startswith("ICSP"):
        return "spi", 5
    if pid.startswith("A") and pid[1:].isdigit() or pid == "AREF":
        return "analog", 5
    if pid == "NC":
        return "nc", 0
    return "digital", 5


def _silkscreen(out_dir):
    lay = Layout((-W / 2, -H / 2, W / 2, H / 2), background="#0f6f8f")
    trace = "#0d6481"
    white = "#f4f4f0"
    # decorative traces
    for y in (20, 23, 26, 29):
        lay.line(*P(12, y), *P(28, y), 0.35, trace)
    for x in (35, 38, 41):
        lay.line(*P(x, 22), *P(x, 44), 0.35, trace)
    lay.line(*P(10, 12), *P(26, 12), 0.5, trace)
    # mounting holes: tin ring + dark centre
    for x, y in MOUNT_HOLES:
        lay.disc(*P(x, y), 2.4, "#c9ccce")
        lay.disc(*P(x, y), 1.6, "#101010")
    # header labels
    for pins, xi, yi in HEADERS:
        for i, pid in enumerate(pins):
            x, y = P(xi * 25.4 + i * PITCH, yi * 25.4)
            ly = y - 3.6 if yi > 1 else y + 3.6
            lay.text(x, ly, _label(pid), 1.0, white, rot=90)
    lay.text(*P(41, 44.2), "DIGITAL (PWM~)", 1.6, white)
    lay.text(*P(35, 9.0), "POWER", 1.5, white)
    lay.text(*P(57, 9.0), "ANALOG IN", 1.5, white)
    lay.text(*P(46, 28.5), "UNO R3", 4.2, white)
    lay.text(*P(46, 24.2), "compatible", 2.0, white)
    lay.text(*P(60.2, 26.67), "ICSP", 1.2, white, rot=90)
    lay.text(*P(5.5, 45.5), "RESET", 1.1, white)
    for name, (x, y, _c, label) in LEDS.items():
        lay.text(*P(x + 3.0, y), label, 1.1, white, align="LEFT")
    # chip outline
    x0, y0 = P(28.8, 12.9)
    x1, y1 = P(65.2, 21.1)
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        lay.line(*a, *b, 0.25, white)
    return lay.render(os.path.join(out_dir, "uno_silkscreen.png"), 2048)


def build(part_id="uno", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board", cirku_mcu="atmega328p")

    img = _silkscreen(tex_dir)
    textured("M_Uno_Silk", img, 0.0, 0.45)

    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, W, H, T, "M_PCB_Blue")
    pcb_top = MeshBuilder("pcb_top")  # separate thin top so only it carries the texture
    pcb_top.quad((0, 0, T + 0.005), (W, H), "M_Uno_Silk")
    pcb.build(col, root)
    top = pcb_top.build(col, root)
    planar_uv(top, rect_mm=(-W / 2, -H / 2, W / 2, H / 2))

    parts = MeshBuilder("components")
    # USB-B (overhangs the left edge) and DC barrel jack
    x, y = P(1.8, 38.1)
    parts.box_z0(x, y, T, 16.0, 12.0, 10.9, "M_Metal_Steel")
    parts.box_z0(x - 7.0, y, T + 2.5, 2.2, 8.0, 7.0, "M_Hole")
    x, y = P(5.05, 7.6)
    parts.box_z0(x, y, T, 13.7, 8.9, 10.9, "M_Plastic_Black")
    parts.cylinder((x - 6.9, y, T + 6.3), 3.2, 0.3, "M_Hole", segments=16, rot_deg=(0, 90, 0), smooth=False)
    # ATmega328P in DIP-28 (on a socket)
    cx, cy = P(47.0, 17.0)
    parts.box_z0(cx, cy, T, 36.4, 8.6, 1.0, "M_Plastic_Black")
    parts.box_z0(cx, cy, T + 1.0, 35.2, 7.4, 3.0, "M_Chip")
    for i in range(14):
        px = cx - 6.5 * PITCH + i * PITCH
        for s in (-1, 1):
            parts.box_z0(px, cy + s * 3.95, T + 1.0, 0.5, 0.6, 1.8, "M_Metal_Tin")
    # USB-serial chip (QFN), 16 MHz crystal, regulator, two electrolytic caps
    x, y = P(19.5, 36.5)
    parts.box_z0(x, y, T, 5.0, 5.0, 0.9, "M_Chip")
    x, y = P(32.5, 27.0)
    parts.box_z0(x, y, T, 11.0, 4.6, 3.6, "M_Metal_Steel")
    x, y = P(17.0, 5.0)
    parts.box_z0(x, y, T, 6.5, 3.5, 1.6, "M_Chip")
    parts.box_z0(x, y + 2.6, T, 3.2, 1.6, 0.25, "M_Metal_Tin")
    for xx in (17.5, 23.5):
        x, y = P(xx, 13.0)
        parts.cylinder((x, y, T + 2.9), 3.15, 5.8, "M_Metal_Steel", segments=20)
        parts.cylinder((x, y, T + 5.85), 2.6, 0.1, "M_Plastic_Black", segments=20, smooth=False)
    # small passives scattered (0805 resistors/caps)
    for (xx, yy) in ((24, 33), (24, 31), (31, 33), (36, 47), (40, 47), (52, 30), (55, 30), (12, 30), (14, 26)):
        x, y = P(xx, yy)
        parts.box_z0(x, y, T, 2.0, 1.25, 0.5, "M_Ceramic_Tan")
    # ICSP header (male 2x3, right side)
    x, y = P(63.5, 24.13)
    icsp = add_header(parts, (x, y, T), cols=3, rows=2, kind="male", axis="y", pin_mat="M_Metal_Gold")
    # (order: col along +y for row 0 then row 1; map to standard ICSP numbering)
    icsp_ids = ["ICSP_MISO", "ICSP_SCK", "ICSP_RESET", "ICSP_5V", "ICSP_MOSI", "ICSP_GND"]

    contacts = {}
    for pins, xi, yi in HEADERS:
        x, y = P(xi * 25.4, yi * 25.4)
        pts = add_header(parts, (x, y, T), cols=len(pins), kind="female")
        contacts.update(zip(pins, pts))
    # reset button (SMD 6x6) body; cap is a control
    rx, ry = P(5.5, 49.5)
    parts.box_z0(rx, ry, T, 6.0, 6.0, 3.1, "M_Metal_Steel")
    parts.build(col, root)

    cap = MeshBuilder("ctrl_reset")
    top_z = T + 3.1
    cap.cylinder((rx, ry, top_z + 0.8), 1.75, 1.6, "M_Plastic_Black", segments=16)
    cap.build(col, root, origin_mm=(rx, ry, top_z), cirku_ctrl="press", axis="z", min=-0.3, max=0.0)

    # status LEDs (0805), each its own light_ mesh + M_Emit_ material
    for name, (x, y, lit, _label_) in LEDS.items():
        emit_material(name, lit)
        m = MeshBuilder(f"light_{name}")
        lx, ly = P(x, y)
        m.box_z0(lx, ly, T, 2.0, 1.25, 0.6, f"M_Emit_{name}")
        m.build(col, root, channel="single")

    for pid, c in contacts.items():
        make_pin(pid, root, col, c, direction="up")
    for pid, c in zip(icsp_ids, icsp):
        make_pin(pid, root, col, c, direction="up", pitch_mm=PITCH)

    pins = []
    for pid in list(contacts) + icsp_ids:
        t, v = _pin_type(pid)
        pins.append({"id": pid, "label": _label(pid), "type": t, "voltage": v})
    return root, dict(category="boards", name="Uno R3 compatible", budget="large_board", pins=pins,
                      fidelity="cycle-accurate", properties={"mcu": "atmega328p", "clock_hz": 16000000})
