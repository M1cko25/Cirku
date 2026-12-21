"""Arduino shields (9.11, ADR-091): sensor shield v5, prototype shield, LCD keypad shield, L293D motor
shield and 4-relay shield. Generic names, no logos (ADR-004).

Every shield is the Uno outline (68.58 x 53.34 mm) with its origin on the PCB underside centre, exactly
like `boards/uno.py`, so the pins sit on the Uno's header positions and a mounted shield (whose origin
is the host's origin plus the header height, 10.1 mm) lines up. Male legs go down 11 mm under the board
into the host sockets. The shields that stack (all but the sensor shield) carry female pass-through
headers on top at the same positions: those are the `pin_<id>` contact points (the same 32 ids as the
Uno). Each shield's `part.json` carries a `mount` block (see `packages/parts/src/mounting.ts`).
"""
import os

import bpy

from .boards.uno import HEADERS, H, P, T, W, _label
from .char_displays import _lcd_body
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection, planar_uv
from .materials import emit_material, textured
from .module import chip, passives, screw_terminal, side_pin, smd_led
from .pin_header import add_header
from .texture2d import Layout
from . import breadboard as bb_model

MASK_HEX = {"M_PCB_Blue": "#0f6f8f", "M_PCB_Green": "#1f6b3a", "M_PCB_Black": "#1a1a1a",
            "M_PCB_Purple": "#5b2a86", "M_PCB_Red": "#a3231f"}
WHITE = "#f4f4f0"
LEG_DEPTH = 11.0  # male legs under the PCB, into the host's sockets
MOUNT_HOLES = [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]

# The 32 header pins of an Uno / Mega shield, in the order of `boards/uno.py`.
HEADER_PIN_IDS = [pid for pins, _x, _y in HEADERS for pid in pins]
POWER_PINS = {"5V": 5, "3V3": 3.3, "VIN": 9, "IOREF": 5}


def header_pin_meta(pid):
    """part.json pin of a pass-through header pin. GND is passive (a `gnd` pin would force its net to
    0 V and hide a missing ground, ADR-066); the supply pins are loads, not sources."""
    if pid.startswith("GND"):
        return {"id": pid, "label": "GND", "type": "passive", "voltage": 0, "direction": "ground"}
    if pid in POWER_PINS:
        return {"id": pid, "label": pid, "type": "power", "voltage": POWER_PINS[pid], "direction": "input"}
    if pid in ("SCL", "SDA"):
        return {"id": pid, "label": pid, "type": "i2c", "voltage": 5}
    if pid == "AREF" or (pid[0] == "A" and pid[1:].isdigit()):
        return {"id": pid, "label": pid, "type": "analog", "voltage": 5}
    if pid == "NC":
        return {"id": pid, "label": "NC", "type": "nc", "voltage": 0}
    if pid == "RESET":
        return {"id": pid, "label": "RESET", "type": "digital", "voltage": 5}
    return {"id": pid, "label": _label(pid), "type": "digital", "voltage": 5}


def _silk(part_id, mask, tex_dir, title, subtitle, header_labels=True, extra=None):
    lay = Layout((-W / 2, -H / 2, W / 2, H / 2), background=MASK_HEX[mask])
    for x, y in MOUNT_HOLES:
        lay.disc(*P(x, y), 2.4, "#c9ccce")
        lay.disc(*P(x, y), 1.6, "#101010")
    if header_labels:
        for pins, xi, yi in HEADERS:
            for i, pid in enumerate(pins):
                x, y = P(xi * 25.4 + i * PITCH, yi * 25.4)
                ly = y - 3.6 if yi > 1 else y + 3.6
                lay.text(x, ly, _label(pid), 1.0, WHITE, rot=90)
    lay.text(*P(34.3, 26.67), title, 3.2, WHITE)
    lay.text(*P(34.3, 22.6), subtitle, 1.6, WHITE)
    if extra:
        extra(lay)
    return lay.render(os.path.join(tex_dir, f"{part_id}_board.png"), 2048)


def _base(part_id, mask, tex_dir, title, subtitle, passthrough=True, header_labels=True, extra=None):
    """PCB with silkscreen, male legs and (optionally) the pass-through female headers.
    Returns (col, root, parts MeshBuilder, contacts {pin id: point})."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board")
    img = _silk(part_id, mask, tex_dir, title, subtitle, header_labels, extra)
    textured(f"M_{part_id}_Board", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, W, H, T, mask)
    top = MeshBuilder("pcb_top")
    top.quad((0, 0, T + 0.005), (W, H), f"M_{part_id}_Board")
    pcb.build(col, root)
    ob = top.build(col, root)
    planar_uv(ob, rect_mm=(-W / 2, -H / 2, W / 2, H / 2))

    parts = MeshBuilder("components")
    contacts = {}
    legs = MeshBuilder("legs")
    for pins, xi, yi in HEADERS:
        x0, y0 = P(xi * 25.4, yi * 25.4)
        for i in range(len(pins)):
            legs.box_z0(x0 + i * PITCH, y0, -LEG_DEPTH, 0.64, 0.64, LEG_DEPTH + T + 1.0, "M_Metal_Gold")
        if passthrough:
            pts = add_header(parts, (x0, y0, T), cols=len(pins), kind="female")
            contacts.update(zip(pins, pts))
    legs.build(col, root)
    return col, root, parts, contacts


def _finish_pass_through(col, root, contacts):
    for pid, c in contacts.items():
        make_pin(pid, root, col, c, direction="up")


def _mount_spec(passthrough, uses=None, shares=None, extra_pins=None, pin_map=None):
    header_pins = list(HEADER_PIN_IDS) if passthrough else []
    header_pins += list(extra_pins or [])
    spec = {"header": "arduino_r3", "voltage": 5, "headerPins": header_pins}
    if pin_map:
        spec["pinMap"] = pin_map
    if passthrough:
        spec["passThrough"] = True
    if uses:
        spec["uses"] = uses
    if shares:
        spec["shares"] = shares
    return spec


def _info(function, pinout=None, notes=None):
    info = {"function": function, "package": "Arduino Uno / Mega shield"}
    if notes:
        info["notes"] = notes
    return info


def _meta(part_id, name, pins, budget="large_board", fidelity="behavioural", properties=None, mount=None,
          info=None, connectivity=None, behaviour=None, description=None):
    meta = dict(category="shields", name=name, budget=budget, pins=pins, fidelity=fidelity,
                properties=properties or {}, mount=mount, info=info)
    if connectivity:
        meta["connectivity"] = connectivity
    if description:
        meta["description"] = description
    return meta


# --------------------------------------------------------------------------- sensor shield v5

def build_sensor_shield(part_id="shield_sensor_v5", tex_dir=None):
    """Every digital and analog pin as a G-V-S 3-pin header, plus an I2C and a serial header. No
    pass-through headers: nothing stacks on it. G and V pins map onto the host's GND and 5V."""
    def extra(lay):
        lay.text(*P(34.3, 14.0), "G  V  S", 1.6, WHITE)
        lay.text(*P(60.0, 20.0), "I2C", 1.4, WHITE)
        lay.text(*P(12.0, 20.0), "SERIAL", 1.4, WHITE)

    col, root, parts, _ = _base(part_id, "M_PCB_Blue", tex_dir, "SENSOR SHIELD V5", "G-V-S breakout",
                                passthrough=False, header_labels=False, extra=extra)
    pins, pin_map = [], {}
    pin_pts = {}

    def gvs(pid, x, y, outer_is_plus_y):
        """One G-V-S header: S on the board edge (the host header position), V and G towards the middle."""
        step = -PITCH if outer_is_plus_y else PITCH
        origin = (x, y + 2 * step) if outer_is_plus_y else (x, y)  # add_header runs along +y
        pts = add_header(parts, (origin[0], origin[1], T), cols=3, axis="y", kind="male",
                         male_below=0.5)
        if outer_is_plus_y:  # contacts run +y: G, V, S
            pin_pts[f"{pid}_G"], pin_pts[f"{pid}_V"], pin_pts[pid] = pts
        else:  # S, V, G
            pin_pts[pid], pin_pts[f"{pid}_V"], pin_pts[f"{pid}_G"] = pts
        pin_map[f"{pid}_V"] = "5V"
        pin_map[f"{pid}_G"] = "GND_1"

    for pins_row, xi, yi in HEADERS:
        for i, pid in enumerate(pins_row):
            if not (pid.startswith("D") or (pid[0] == "A" and pid[1:].isdigit() and pid != "AREF")):
                continue
            if pid.startswith("D") and not pid[1:].isdigit():
                continue
            x, y = P(xi * 25.4 + i * PITCH, yi * 25.4)
            gvs(pid, x, y, outer_is_plus_y=(yi > 1))
    # I2C (GND VCC SDA SCL) and serial (GND VCC TXD RXD) 4-pin headers
    for names, ox, oy, mapping in (
        (("I2C_GND", "I2C_VCC", "I2C_SDA", "I2C_SCL"), *P(60.0, 17.5), {"I2C_GND": "GND_1", "I2C_VCC": "5V", "I2C_SDA": "SDA", "I2C_SCL": "SCL"}),
        (("SER_GND", "SER_VCC", "SER_TXD", "SER_RXD"), *P(10.0, 17.5), {"SER_GND": "GND_1", "SER_VCC": "5V", "SER_TXD": "D1", "SER_RXD": "D0"}),
    ):
        pts = add_header(parts, (ox, oy, T), cols=4, axis="x", kind="male", male_below=0.5)
        for n, pt in zip(names, pts):
            pin_pts[n] = pt
        pin_map.update(mapping)
    # screw terminal for external power (not wired inside the model: jumper off)
    screw_terminal(parts, *P(34.3, 9.0), T, 2, facing="-y", pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue")
    smd_led(col, root, "power", *P(52.0, 9.0), T, "#38e05a")
    parts.build(col, root)
    for pid, c in pin_pts.items():
        make_pin(pid, root, col, c, direction="up")

    for pid, _c in pin_pts.items():
        if pid.endswith("_V"):
            pins.append({"id": pid, "label": "V", "type": "passive", "voltage": 5})
        elif pid.endswith("_G"):
            pins.append({"id": pid, "label": "G", "type": "passive", "voltage": 0, "direction": "ground"})
        elif pid.startswith(("I2C_", "SER_")):
            pins.append({"id": pid, "label": pid.split("_", 1)[1],
                         "type": "i2c" if pid in ("I2C_SDA", "I2C_SCL") else "passive", "voltage": 5})
        else:
            pins.append(header_pin_meta(pid))
    header_pins = [p["id"] for p in pins]
    mount = {"header": "arduino_r3", "voltage": 5, "headerPins": header_pins, "pinMap": pin_map}
    info = _info("Breaks every digital and analog pin of an Uno or Mega out as a G-V-S 3-pin header (ground, 5 V, signal) for servos and sensor modules, plus an I2C and a serial header.",
                 notes=["S is the board pin (D2 is the S pin of the D2 header), V is 5 V, G is ground.",
                        "I2C: GND, VCC, SDA, SCL. Serial: GND, VCC, TXD (D1), RXD (D0).",
                        "Nothing stacks on this shield (no pass-through headers).",
                        "It only passes the pins through: it uses no pin for a job of its own."])
    return root, _meta(part_id, "Sensor shield v5", pins, mount=mount, info=info, fidelity="logic-level",
                       description="Uno/Mega sensor shield: every digital and analog pin as a G-V-S header, I2C and serial headers.")


# --------------------------------------------------------------------------- prototype shield

def build_proto_shield(part_id="shield_proto", tex_dir=None):
    """Pass-through headers and a mini 170-hole breadboard on top. The breadboard holes work like
    `breadboard_170` (packages/parts/src/breadboard.ts: `PROTO_SHIELD_BREADBOARD_CENTER`)."""
    col, root, parts, contacts = _base(part_id, "M_PCB_Red", tex_dir, "PROTOTYPE SHIELD", "mini breadboard")
    bw, bh, height = 46.0, 35.5, 8.5
    cx, cy = 6.5, 0.0
    img = bb_model._texture("170", bb_model.KINDS["170"], tex_dir)
    textured("M_ProtoBB_Top", img, 0.0, 0.6)
    mb = MeshBuilder("minibreadboard")
    mb.box_z0(cx, cy, T, bw, bh, height - 1.0, "M_Breadboard")
    ch = 2.4
    slab = (bh - ch) / 2
    mb.box_z0(cx, cy - (ch / 2 + slab / 2), T + height - 1.0, bw, slab, 1.0, "M_ProtoBB_Top")
    mb.box_z0(cx, cy + (ch / 2 + slab / 2), T + height - 1.0, bw, slab, 1.0, "M_ProtoBB_Top")
    ob = mb.build(col, root)
    planar_uv(ob, rect_mm=(cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2))
    # reset button (the real shields have one) as part of the board
    rx, ry = P(5.5, 49.5)
    parts.box_z0(rx, ry, T, 6.0, 6.0, 3.1, "M_Metal_Steel")
    smd_led(col, root, "power", *P(58.5, 37.5), T, "#38e05a")
    parts.build(col, root)
    _finish_pass_through(col, root, contacts)
    pins = [header_pin_meta(p) for p in HEADER_PIN_IDS]
    mount = _mount_spec(True)
    connectivity = {"kind": "breadboard", "columns": 17, "rowGroups": ["abcde", "fghij"], "rails": []}
    info = _info("Stackable shield with a mini 170-hole breadboard on top. Plug parts into its holes like on a breadboard, and wire the header sockets to them.",
                 notes=["Holes a1..j17: five holes of a column (a-e or f-j) are joined, nothing across the centre channel.",
                        "Header sockets re-expose every Uno pin, so wires and another shield still plug in.",
                        "The board uses no pin for a job of its own."])
    return root, _meta(part_id, "Prototype shield (mini breadboard)", pins, mount=mount, info=info, fidelity="logic-level",
                       connectivity=connectivity,
                       description="Uno/Mega prototyping shield with a mini 170-hole breadboard.")


# --------------------------------------------------------------------------- LCD keypad shield

KEYPAD_KEYS = ("RIGHT", "UP", "DOWN", "LEFT", "SELECT")


def build_lcd_keypad_shield(part_id="shield_lcd_keypad", tex_dir=None):
    """16x2 LCD (RS D8, E D9, D4-D7, backlight D10), five keys and RESET. The keys are read on A0
    through a resistor ladder (behaviour). Keys are `ctrl_key_<NAME>` press meshes."""
    def extra(lay):
        for i, name in enumerate(KEYPAD_KEYS):
            x, y = P(22.0 + i * 9.0, 11.0)
            lay.text(x, y - 5.2, name, 1.1, WHITE)

    col, root, parts, contacts = _base(part_id, "M_PCB_Black", tex_dir, "LCD KEYPAD", "16x2 + 5 keys", extra=extra)
    # LCD on spacers above the pass-through headers (8.5 mm + 0.5)
    lcd_mb = MeshBuilder("lcd_spacers")
    for sx in (-30.0, 30.0):
        for sy in (-8.0, 14.0):
            lcd_mb.cylinder((sx, sy, T + 4.75), 1.8, 9.0, "M_Metal_Brass", segments=10)
    lcd_mb.build(col, root)
    # LCD module centred in x and moved towards the digital side, above the female headers
    before = set(bpy.data.objects)
    _lcd_body(col, root, part_id, T + 9.0, tex_dir)
    for ob in set(bpy.data.objects) - before:
        if ob.parent is root:
            ob.location.y += 5.0 * 0.001  # +5 mm towards the digital header side
    # keys along the analog side, under the LCD overhang: x spread 9 mm
    key_x0 = -18.0
    for i, name in enumerate(KEYPAD_KEYS):
        x, y = key_x0 + i * 9.0, -17.0
        parts.box_z0(x, y, T, 6.0, 6.0, 3.4, "M_Metal_Steel")
    rx, ry = -30.0, -17.0
    parts.box_z0(rx, ry, T, 6.0, 6.0, 3.4, "M_Metal_Steel")
    smd_led(col, root, "power", *P(58.5, 37.5), T, "#38e05a")
    parts.build(col, root)
    for i, name in enumerate(KEYPAD_KEYS):
        x, y = key_x0 + i * 9.0, -17.0
        cap = MeshBuilder(f"ctrl_key_{name}")
        top_z = T + 3.4
        cap.cylinder((x, y, top_z + 0.9), 2.0, 1.8, "M_Plastic_Black" if name != "SELECT" else "M_Plastic_Red", segments=16)
        cap.build(col, root, origin_mm=(x, y, top_z), cirku_ctrl="press", axis="z", min=-0.4, max=0.0)
    cap = MeshBuilder("ctrl_reset")
    cap.cylinder((rx, ry, T + 3.4 + 0.9), 2.0, 1.8, "M_Plastic_Red", segments=16)
    cap.build(col, root, origin_mm=(rx, ry, T + 3.4), cirku_ctrl="press", axis="z", min=-0.4, max=0.0)
    _finish_pass_through(col, root, contacts)
    pins = [header_pin_meta(p) for p in HEADER_PIN_IDS]
    uses = {"D4": "LCD D4", "D5": "LCD D5", "D6": "LCD D6", "D7": "LCD D7", "D8": "LCD RS", "D9": "LCD E",
            "D10": "LCD backlight", "A0": "keys"}
    mount = _mount_spec(True, uses=uses)
    info = _info("16x2 character LCD (HD44780) and five keys on an Uno or Mega shield. The standard LiquidCrystal lcd(8, 9, 4, 5, 6, 7) and analogRead(A0) sketches work.",
                 notes=["LCD: RS = D8, E = D9, D4-D7 = D4-D7, backlight = D10 (high = on).",
                        "Keys on A0 through a resistor ladder, about: RIGHT 0, UP 93, DOWN 254, LEFT 414, SELECT 640 (of 1023 at 5 V); no key = 1023.",
                        "RESET button resets the board."])
    return root, _meta(part_id, "LCD keypad shield (16x2)", pins, mount=mount, info=info,
                       properties={"cols": 16, "rows": 2, "backlight": "green", "keys": list(KEYPAD_KEYS),
                                   "ladder_pullup_ohm": 10000,
                                   "ladder_ohm": {"RIGHT": 0, "UP": 1000, "DOWN": 3300, "LEFT": 6800, "SELECT": 16700}},
                       description="Uno/Mega LCD keypad shield: 16x2 LCD on D4-D9 and five keys on A0.")


# --------------------------------------------------------------------------- L293D motor shield

def _dip16(mb, cx, cy, z):
    """DIP-16 body 19.3 x 6.4 mm with legs, long axis along X."""
    mb.box_z0(cx, cy, z, 19.3, 6.4, 3.3, "M_Chip")
    for i in range(8):
        x = cx + (i - 3.5) * PITCH
        for s in (-1, 1):
            mb.box_z0(x, cy + s * 3.8, z, 0.5, 1.4, 0.4, "M_Metal_Tin")
            mb.box_z0(x, cy + s * 4.2, z - 0.0, 0.5, 0.5, 0.4, "M_Metal_Tin")


def build_motor_shield(part_id="shield_motor_l293d", tex_dir=None):
    """Two L293D, a 74HC595 for the directions, four 2-pin motor terminals, two servo headers and an
    external power terminal, like the common v1 motor shield."""
    def extra(lay):
        for name, (x, y) in {"M1": (-20, 12.2), "M2": (-8, 12.2), "M3": (8, -12.2), "M4": (20, -12.2)}.items():
            lay.text(x, y, name, 1.4, WHITE)
        lay.text(*P(8.0, 44.0), "SERVO 1", 1.1, WHITE)
        lay.text(*P(8.0, 38.0), "SERVO 2", 1.1, WHITE)
        lay.text(*P(58.0, 14.0), "EXT PWR", 1.2, WHITE)

    col, root, parts, contacts = _base(part_id, "M_PCB_Purple", tex_dir, "MOTOR SHIELD", "L293D x2 + 74HC595", extra=extra)
    _dip16(parts, -14.0, 4.0, T)
    _dip16(parts, 12.0, 4.0, T)
    chip(parts, -18.0, -6.0, T, 10.0, 4.0, 1.5, 8)  # 74HC595 (SOIC-16)
    passives(parts, [(-8.0, -8.0), (-4.0, -8.0), (0.0, -8.0), (4.0, -8.0)], T)
    pin_pts = {}
    # motor terminals: M1/M2 on the +Y side, M3/M4 on the -Y side. Wire openings face outwards.
    term_pins = {}
    for name, (x, y, facing) in {"M1": (-20.0, 16.0, "+y"), "M2": (-8.0, 16.0, "+y"),
                                 "M3": (8.0, -16.0, "-y"), "M4": (20.0, -16.0, "-y")}.items():
        pts = screw_terminal(parts, x, y, T, 2, facing=facing, pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue")
        term_pins[name] = (pts, facing)
    # external power terminal
    pts = screw_terminal(parts, 28.0, 0.0, T, 2, facing="+x", pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue")
    term_pins["EXT_PWR"] = (pts, "+x")
    # servo headers (3-pin male up): SERVO 1 = D10, SERVO 2 = D9; pins GND, VCC, SIG
    servo_x = -29.0
    for name, y0 in (("SER1", 9.0), ("SER2", -9.0)):
        pts = add_header(parts, (servo_x, y0 - PITCH, T), cols=3, axis="y", kind="male", male_below=0.5)
        for suffix, pt in zip(("GND", "VCC", "SIG"), pts):
            pin_pts[f"{name}_{suffix}"] = pt
    smd_led(col, root, "power", *P(58.5, 37.5), T, "#38e05a")
    parts.build(col, root)
    _finish_pass_through(col, root, contacts)
    for pid, pt in pin_pts.items():
        make_pin(pid, root, col, pt, direction="up")
    pins = [header_pin_meta(p) for p in HEADER_PIN_IDS]
    for name, (pts, facing) in term_pins.items():
        ids = ("EXT_PWR_PLUS", "EXT_PWR_GND") if name == "EXT_PWR" else (f"{name}A", f"{name}B")
        for pid, pt in zip(ids, pts):
            side_pin(col, root, pid, pt, facing)
            pins.append({"id": pid, "label": pid.replace("_", " "), "type": "terminal", "voltage": 12})
    for pid in pin_pts:
        t = "passive"
        pins.append({"id": pid, "label": pid.split("_")[1], "type": t, "voltage": 0 if pid.endswith("GND") else 5,
                     **({"direction": "ground"} if pid.endswith("GND") else {})})
    pin_map = {"SER1_GND": "GND_1", "SER1_VCC": "5V", "SER1_SIG": "D10",
               "SER2_GND": "GND_1", "SER2_VCC": "5V", "SER2_SIG": "D9", "EXT_PWR_GND": "GND_1"}
    uses = {"D3": "M2 PWM", "D4": "direction clock", "D5": "M4 PWM", "D6": "M3 PWM", "D7": "direction enable",
            "D8": "direction data", "D9": "servo 2", "D10": "servo 1", "D11": "M1 PWM", "D12": "direction latch"}
    mount = _mount_spec(True, uses=uses, extra_pins=list(pin_map), pin_map=pin_map)
    info = _info("Four DC motors (or two steppers) and two servos from an Uno or Mega, through two L293D and a 74HC595 like the common v1 motor shield. AFMotor-style sketches work.",
                 notes=["74HC595 direction register: DIR_LATCH D12, DIR_CLK D4, DIR_EN D7 (low = on), DIR_SER D8.",
                        "PWM enables: M1 D11, M2 D3, M3 D6, M4 D5. Servo headers: SERVO 1 = D10, SERVO 2 = D9.",
                        "Motor supply on EXT PWR (5 to 12 V); its ground is the board ground. An output is the supply minus about 1.4 V.",
                        "Two steppers: M1+M2 and M3+M4 (each motor terminal pair is one coil)."])
    return root, _meta(part_id, "Motor shield (L293D)", pins, mount=mount, info=info,
                       properties={"drop_v": 1.4},
                       description="Uno/Mega motor shield: 4 DC motors or 2 steppers and 2 servo headers through two L293D and a 74HC595.")


# --------------------------------------------------------------------------- 4-relay shield

RELAY_PINS = (("K1", "D7"), ("K2", "D6"), ("K3", "D5"), ("K4", "D4"))


def build_relay_shield(part_id="shield_relay_4ch", tex_dir=None):
    """Four relays on D7, D6, D5, D4 (K1..K4), each with an LED and a 3-way screw terminal (COM, NO, NC)."""
    def extra(lay):
        for i, (k, d) in enumerate(RELAY_PINS):
            lay.text(*P(8.0 + i * 15.0, 17.0), f"{k} {d}", 1.3, WHITE)

    col, root, parts, contacts = _base(part_id, "M_PCB_Green", tex_dir, "4 RELAY SHIELD", "K1 D7  K2 D6  K3 D5  K4 D4", extra=extra)
    term_pins = []
    for i, (k, d) in enumerate(RELAY_PINS):
        x = -24.0 + i * 16.0
        parts.box_z0(x, 4.0, T, 15.0, 19.0, 15.5, "M_Plastic_Blue")  # relay cube
        pts = screw_terminal(parts, x, -14.5, T, 3, facing="-y", pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue")
        term_pins.append((k, pts))
        smd_led(col, root, k.lower(), x, 14.5, T, "#38e05a")
    parts.build(col, root)
    _finish_pass_through(col, root, contacts)
    pins = [header_pin_meta(p) for p in HEADER_PIN_IDS]
    for k, pts in term_pins:
        for suffix, pt in zip(("COM", "NO", "NC"), pts):
            pid = f"{k}_{suffix}"
            side_pin(col, root, pid, pt, "-y")
            pins.append({"id": pid, "label": f"{k} {suffix}", "type": "terminal", "voltage": 250})
    uses = {d: f"relay {k}" for k, d in RELAY_PINS}
    mount = _mount_spec(True, uses=uses)
    info = _info("Four 5 V relays driven from D7, D6, D5 and D4 (K1 to K4), like the common 4-channel relay shield. Each relay has COM, NO and NC on a screw terminal.",
                 notes=["K1 = D7, K2 = D6, K3 = D5, K4 = D4. A HIGH pin energises the relay (set property trigger to low for an active-low shield).",
                        "The coils are fed from the host 5 V and ground.",
                        "COM joins NO when the relay is energised, NC when it is not."])
    return root, _meta(part_id, "4-relay shield", pins, mount=mount, info=info,
                       properties={"trigger": "high", "coil_v": 5, "contact_a": 10},
                       description="Uno/Mega 4-channel relay shield on D4-D7.")


# --------------------------------------------------------------------------- Ethernet shield (9.12)

def build_ethernet_shield(part_id="shield_ethernet", tex_dir=None):
    """W5100 Ethernet shield: RJ45 jack at the USB end, a QFP controller, an SD slot and the
    pass-through headers. SPI on D10 (CS), D11-D13; the SD slot (CS D4) is a stub (ADR-092)."""
    def extra(lay):
        x, y = P(37.0, 15.0)
        lay.text(x, y, "SPI D10 CS", 1.1, WHITE)
        x, y = P(58.5, 29.5)
        lay.text(x, y, "SD", 1.3, WHITE)

    col, root, parts, contacts = _base(part_id, "M_PCB_Blue", tex_dir, "ETHERNET SHIELD", "W5100  10/100", extra=extra)
    # RJ45 jack: 16 x 21 x 13.5 mm, opening towards the board edge (-x), shield tabs on the sides
    jx, jy = P(10.5, 36.0)
    parts.box_z0(jx, jy, T, 21.0, 16.0, 13.5, "M_Metal_Steel")
    parts.box_z0(jx - 10.6, jy, T + 2.0, 0.3, 11.5, 8.0, "M_Hole")  # the socket opening
    parts.box_z0(jx - 10.2, jy, T + 0.5, 0.8, 8.0, 1.2, "M_Plastic_Black")  # contact comb
    # link / activity LEDs on the jack
    smd_led(col, root, "link", jx + 2.0, jy - 6.0, T + 13.5, "#38e05a", size=(2.4, 1.2, 0.4))
    smd_led(col, root, "act", jx + 2.0, jy + 6.0, T + 13.5, "#ffb21a", size=(2.4, 1.2, 0.4))
    # W5100 (QFP-80 style body) and its crystal
    chip(parts, *P(41.0, 22.0), T, 14.0, 14.0, h=1.6, legs_per_side=10)
    parts.box_z0(*P(30.0, 26.0), T, 11.0, 4.5, 3.6, "M_Metal_Steel")  # 25 MHz crystal
    # magnetics transformer next to the jack
    parts.box_z0(*P(26.0, 36.0), T, 11.0, 7.0, 5.0, "M_Plastic_Black")
    passives(parts, [P(34.0, 15.0), P(36.0, 15.0), P(48.0, 31.0), P(50.0, 31.0), P(31.0, 21.0)], T)
    # micro SD slot (stub): a flat steel cage overhanging the board edge on the +x side
    parts.box_z0(*P(61.0, 24.0), T, 13.5, 12.0, 1.9, "M_Metal_Steel")
    parts.box_z0(*P(66.0, 24.0), T + 0.4, 3.5, 11.0, 1.1, "M_Hole")
    smd_led(col, root, "power", *P(58.5, 37.5), T, "#38e05a")
    parts.build(col, root)
    _finish_pass_through(col, root, contacts)
    pins = [header_pin_meta(p) for p in HEADER_PIN_IDS]
    uses = {"D10": "Ethernet chip select", "D11": "SPI MOSI (Ethernet)", "D12": "SPI MISO (Ethernet)",
            "D13": "SPI clock (Ethernet)"}
    mount = _mount_spec(True, uses=uses)
    info = _info("WIZnet W5100 Ethernet controller on SPI (chip select D10, MOSI D11, MISO D12, SCK D13). The standard Arduino Ethernet library runs on it unchanged: DHCP (Ethernet.begin(mac)), a static IP, EthernetClient, EthernetServer, HTTP and MQTT through PubSubClient. In the simulation the RJ45 jack is plugged into the first Wi-Fi router of the project (its LAN port), so the shield gets that router's address range and reaches the built-in broker and HTTP mock like a Wi-Fi board does.",
                 notes=["Pins used: D10 (chip select), D11, D12, D13 (SPI). A shield that uses D10 as well (LCD keypad backlight, motor shield servo 2) is reported as a pin conflict.",
                        "The SD card slot (chip select D4) is a stub: there is no virtual SD card yet, so SD.begin(4) fails like an empty slot. D4 is not reported as used.",
                        "Needs a Wi-Fi router in the project: it supplies DHCP, DNS and the gateway. With no router Ethernet.begin(mac) returns 0, like a cable that goes nowhere.",
                        "On a Mega the SPI bus is the hardware SPI (pins 50, 51, 52) as on the real shield; chip select is still D10.",
                        "The real-internet bridge applies when switched on: HTTP and MQTT calls to hosts routed to the real internet go out through it. There is no TLS, as on the real W5100.",
                        "Pass-through headers: another shield can stack on top."])
    return root, _meta(part_id, "Ethernet shield (W5100)", pins, mount=mount, info=info,
                       properties={"chip": "W5100", "sd_slot": False},
                       description="Uno/Mega Ethernet shield: a W5100 on SPI (CS D10) that joins the virtual network through the router.")
