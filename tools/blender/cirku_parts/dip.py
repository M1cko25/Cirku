"""dip family: DIP-14 and DIP-16 logic ICs (74HC00, 74HC02, 74HC04, 74HC08, 74HC14, 74HC32, 74HC86, 74HC595).

Seating plane z = 0 = breadboard surface. Legs point down (pins at -Z) on the 2.54 mm grid in two
rows 7.62 mm (0.3 inch) apart, so a chip straddles the breadboard centre gap: pins 1..N/2 run along the
-Y row left to right, pins N/2+1..N come back along the +Y row right to left (seen from above, notch
at the left end = -X, pin 1 at the bottom-left). The printed part number is a decal texture with the
generic type name only (no maker logo, ADR-004).
"""
import math

import bmesh
from mathutils import Vector

from .common import MM, PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import textured
from .texture2d import label_texture

ROW_SPACING = 7.62  # mm, 0.3 inch
BODY_W = 6.4  # mm
BODY_H = 3.3  # mm
STANDOFF = 0.4  # mm, body bottom above the seating plane
LEG_BELOW = 3.6  # mm, leg tip below the seating plane


# Pin names by physical pin number (1-based). Inputs end in A/B, outputs in Y.
QUAD_2IN = ["1A", "1B", "1Y", "2A", "2B", "2Y", "GND", "3Y", "3A", "3B", "4Y", "4A", "4B", "VCC"]
QUAD_NOR = ["1Y", "1A", "1B", "2Y", "2A", "2B", "GND", "3A", "3B", "3Y", "4A", "4B", "4Y", "VCC"]
HEX_NOT = ["1A", "1Y", "2A", "2Y", "3A", "3Y", "GND", "4Y", "4A", "5Y", "5A", "6Y", "6A", "VCC"]
SR595 = ["QB", "QC", "QD", "QE", "QF", "QG", "QH", "GND", "QHS", "SRCLR", "SRCLK", "RCLK", "OE", "SER", "QA", "VCC"]

TT_2IN = {
    "nand": [(0, 0, 1), (0, 1, 1), (1, 0, 1), (1, 1, 0)],
    "nor": [(0, 0, 1), (0, 1, 0), (1, 0, 0), (1, 1, 0)],
    "and": [(0, 0, 0), (0, 1, 0), (1, 0, 0), (1, 1, 1)],
    "or": [(0, 0, 0), (0, 1, 1), (1, 0, 1), (1, 1, 1)],
    "xor": [(0, 0, 0), (0, 1, 1), (1, 0, 1), (1, 1, 0)],
}

PARTS = {
    "ic_74hc00": dict(text="74HC00", name="74HC00 quad 2-input NAND", order=QUAD_2IN, fn="nand", gates=4,
                      desc="Four independent 2-input NAND gates (DIP-14). Y = NOT (A AND B)."),
    "ic_74hc02": dict(text="74HC02", name="74HC02 quad 2-input NOR", order=QUAD_NOR, fn="nor", gates=4,
                      desc="Four independent 2-input NOR gates (DIP-14). Y = NOT (A OR B). Outputs are on pins 1, 4, 10 "
                           "and 13, unlike the 74HC00/08/32/86."),
    "ic_74hc04": dict(text="74HC04", name="74HC04 hex inverter", order=HEX_NOT, fn="not", gates=6,
                      desc="Six independent inverters (DIP-14). Y = NOT A."),
    "ic_74hc08": dict(text="74HC08", name="74HC08 quad 2-input AND", order=QUAD_2IN, fn="and", gates=4,
                      desc="Four independent 2-input AND gates (DIP-14). Y = A AND B."),
    "ic_74hc14": dict(text="74HC14", name="74HC14 hex Schmitt-trigger inverter", order=HEX_NOT, fn="schmitt", gates=6,
                      desc="Six Schmitt-trigger inverters (DIP-14). Y = NOT A, with hysteresis: the output switches "
                           "low when the input rises past about 0.6 x VCC and high again when it falls below about "
                           "0.4 x VCC."),
    "ic_74hc32": dict(text="74HC32", name="74HC32 quad 2-input OR", order=QUAD_2IN, fn="or", gates=4,
                      desc="Four independent 2-input OR gates (DIP-14). Y = A OR B."),
    "ic_74hc86": dict(text="74HC86", name="74HC86 quad 2-input XOR", order=QUAD_2IN, fn="xor", gates=4,
                      desc="Four independent 2-input exclusive-OR gates (DIP-14). Y = A XOR B."),
    "ic_74hc595": dict(text="74HC595", name="74HC595 8-bit shift register with output latch", order=SR595,
                       fn="shift595", gates=0,
                       desc="8-bit serial-in, parallel-out shift register with an 8-bit output latch and tri-state "
                            "outputs (DIP-16). SER is shifted in on the rising edge of SRCLK; RCLK copies the shift "
                            "register to the outputs QA..QH on its rising edge; OE (active low) releases the outputs; "
                            "SRCLR (active low) clears the shift register; QH' (pin 9) is the last shift stage for "
                            "daisy-chaining."),
}

PIN_LABEL = {"QHS": "QH'", "SRCLR": "SRCLR", "SRCLK": "SRCLK", "RCLK": "RCLK"}
IO_NAMES_595_OUT = {"QA", "QB", "QC", "QD", "QE", "QF", "QG", "QH", "QHS"}


def _pin_meta(pid):
    if pid == "VCC":
        return {"id": "VCC", "label": "VCC", "type": "power", "direction": "input"}
    if pid == "GND":
        # `passive`, not `gnd`: a `gnd` pin always drives its net to 0 V, so an unwired or mis-wired
        # GND pin could never be reported (ADR-066 does the same for module pins).
        return {"id": "GND", "label": "GND", "type": "passive", "direction": "ground"}
    out = pid.endswith("Y") or pid in IO_NAMES_595_OUT
    return {"id": pid, "label": PIN_LABEL.get(pid, pid), "type": "digital", "direction": "output" if out else "input"}


def _truth_table(fn):
    if fn in TT_2IN:
        return {"headers": ["A", "B", "Y"], "rows": [list(r) for r in TT_2IN[fn]]}
    if fn in ("not", "schmitt"):
        return {"headers": ["A", "Y"], "rows": [[0, 1], [1, 0]]}
    return {
        "headers": ["OE", "SRCLR", "SRCLK", "RCLK", "Effect"],
        "rows": [
            ["H", "x", "x", "x", "QA..QH high-impedance (off)"],
            ["L", "x", "x", "rising", "latch: QA..QH = shift register"],
            ["x", "L", "x", "x", "shift register cleared (outputs change on the next RCLK)"],
            ["x", "H", "rising", "x", "shift: QA stage = SER, every stage moves one place toward QH"],
        ],
    }


def _notes(fn):
    base = [
        "Supply 2 V to 6 V between VCC and GND; the outputs only work while both are connected.",
        "Input thresholds: LOW below 0.3 x VCC, HIGH above 0.7 x VCC (HC levels). Between them the input keeps its last level.",
        "Outputs drive about 25 mA at a level of about VCC (high) or 0 V (low); propagation delay about 10 ns.",
        "Tie every unused input to GND or VCC; a floating CMOS input is undefined on real hardware.",
        "On a breadboard the chip straddles the centre gap: pin 1 (by the notch) in row e or f at the left, the other row across the gap.",
    ]
    if fn == "schmitt":
        base[1] = ("Schmitt inputs: the output switches low when the input rises past about 0.6 x VCC and high again "
                   "when it falls below about 0.4 x VCC.")
    if fn == "shift595":
        base += [
            "Arduino: shiftOut(dataPin, clockPin, MSBFIRST, value) on SER and SRCLK, then pulse RCLK HIGH then LOW.",
            "Wire OE to GND and SRCLR to VCC for normal use; QH' feeds the next chip's SER to daisy-chain.",
        ]
    return base


def _outline(length):
    half_l, half_w, r = length / 2, BODY_W / 2, 1.0
    pts = [(half_l, -half_w), (half_l, half_w), (-half_l, half_w)]
    # notch: a half circle biting into the -X end, walked from +Y to -Y
    for k in range(9):
        a = math.pi / 2 - k * math.pi / 8
        pts.append((-half_l + r * math.cos(a), r * math.sin(a)))
    pts.append((-half_l, -half_w))
    return pts


def _prism(mb, pts, z0, z1, mat):
    """Extruded polygon (pts CCW in mm, z0..z1 mm) with its own faces on mb."""
    bm = mb.bm
    idx = mb._slot(mat)
    top = [bm.verts.new(Vector((x, y, z1)) * MM) for x, y in pts]
    bot = [bm.verts.new(Vector((x, y, z0)) * MM) for x, y in pts]
    faces = [bm.faces.new(top), bm.faces.new(list(reversed(bot)))]
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        faces.append(bm.faces.new([bot[i], bot[j], top[j], top[i]]))
    for f in faces:
        f.material_index = idx
        f.smooth = False
    return faces


def build(part_id="ic_74hc00", tex_dir=None):
    p = PARTS[part_id]
    order = p["order"]
    n = len(order)
    per_row = n // 2
    length = per_row * PITCH + 0.9
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="passive")

    top_z = STANDOFF + BODY_H
    body = MeshBuilder("body")
    _prism(body, _outline(length), STANDOFF, top_z, "M_Plastic_Black")
    bmesh.ops.recalc_face_normals(body.bm, faces=list(body.bm.faces))
    # pin-1 dot, bottom-left corner of the top face
    body.cylinder((-length / 2 + 1.7, -BODY_W / 2 + 1.2, top_z), 0.45, 0.06, "M_Plastic_Grey", segments=12, smooth=False)
    img = label_texture(f"{part_id}_label", length * 0.62, 3.2, [p["text"]], tex_dir, bg="#1b1b1e", fg="#d4d4d4",
                        px=256, size=1.8)
    textured(f"M_{part_id}_Label", img, 0.0, 0.5)
    body.decal((length * 0.08, 0.2, top_z + 0.01), (length * 0.62, 3.2), f"M_{part_id}_Label", facing="+z")
    body.build(col, root)

    legs = MeshBuilder("legs")
    pin_pos = {}
    for i, pid in enumerate(order):
        if i < per_row:
            x, y = (i - (per_row - 1) / 2) * PITCH, -ROW_SPACING / 2
        else:
            x, y = ((per_row - 1) / 2 - (i - per_row)) * PITCH, ROW_SPACING / 2
        pin_pos[pid] = (x, y)
        s = 1 if y > 0 else -1
        # shoulder out of the body, then the straight leg down to the tip
        legs.box((x, s * (BODY_W / 2 + 0.2), STANDOFF + 1.5), (0.5, 0.9, 0.25), "M_Metal_Tin")
        legs.box((x, y, (STANDOFF + 1.6 - LEG_BELOW) / 2), (0.5, 0.25, STANDOFF + 1.6 + LEG_BELOW), "M_Metal_Tin")
    legs.build(col, root)

    for pid, (x, y) in pin_pos.items():
        make_pin(pid, root, col, (x, y, -LEG_BELOW), direction="down")

    fn = p["fn"]
    pins = [_pin_meta(pid) for pid in order]
    info = {
        "function": p["desc"],
        "package": f"DIP-{n}",
        "pinout": [{"pin": i + 1, "id": pid, "label": PIN_LABEL.get(pid, pid)} for i, pid in enumerate(order)],
        "truthTable": _truth_table(fn),
        "notes": _notes(fn),
    }
    meta = dict(category="ics", name=p["name"], budget="passive", pins=pins, fidelity="logic-level",
                description=p["desc"], info=info,
                properties={"vcc_range": [2, 6], "t_pd_ns": 10})
    return root, meta
