"""Wave 2 actuators: 1-channel relay module, SG90-style micro servo, active/passive buzzers,
mini submersible pump, 5 V fan.

Moving parts are `anim_` meshes driven by the simulation (origin = pivot). Parts that are not
breadboard-mounted (servo, pump, fan) have their pins on the cable connector / wire ends.
"""
import math

from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import textured
from .module import LEG_BELOW, Silk, chip, header_down, header_xs, passives, pcb, pins, side_pin, smd_led
from .texture2d import label_texture


# --------------------------------------------------------------------------- relay module

def build_relay(part_id="relay_1ch", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    w, d = 50.0, 26.0
    ids = ["VCC", "GND", "IN"]
    ys = header_xs(3)
    hx = -w / 2 + 2.2
    silk = Silk(w, d, "M_PCB_Blue")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.6, y, pid, 1.0, align="LEFT")
    for (x, y) in ((-w / 2 + 3.0, d / 2 - 3.0), (-w / 2 + 3.0, -d / 2 + 3.0), (w / 2 - 3.0, d / 2 - 3.0), (w / 2 - 3.0, -d / 2 + 3.0)):
        silk.hole(x, y, 1.5)
    silk.text(w / 2 - 5.0, 9.0, "NO", 1.0)
    silk.text(w / 2 - 5.0, 0.0, "COM", 1.0)
    silk.text(w / 2 - 5.0, -9.0, "NC", 1.0)
    silk.text(-10.0, -d / 2 + 1.5, "1 RELAY 5V", 1.0)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = []
    for y in ys:
        mb.box_z0(hx, y, 0, PITCH, PITCH, 2.5, "M_Plastic_Black")
        mb.box_z0(hx, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + 2.5 + 1.6 + 1.0, "M_Metal_Gold")
        contacts.append((hx, y, -LEG_BELOW))
    # relay cube with printed label
    img = label_texture(f"{part_id}_label", 15.5, 19.0, ["5VDC", "10A 250VAC", "10A 30VDC"], tex_dir,
                        bg="#1d4fa8", fg="#f0f0f0", px=256)
    textured(f"M_{part_id}_Label", img, 0.0, 0.45)
    rx = 3.0
    mb.box_z0(rx, 0, top, 19.0, 15.5, 15.0, "M_Plastic_Blue")
    mb.decal((rx, 0, top + 15.01), (19.0, 15.5), f"M_{part_id}_Label", facing="+z")
    # screw terminal (3 way) at +X edge, openings face +X
    tx = w / 2 - 4.0
    mb.box_z0(tx, 0, top, 7.5, 15.0, 10.0, "M_Plastic_Blue")
    for y in (-5.0, 0.0, 5.0):
        mb.cylinder((tx - 0.5, y, top + 10.2), 1.6, 0.6, "M_Metal_Steel", segments=12)
        mb.box((tx - 0.5, y, top + 10.52), (2.6, 0.4, 0.05), "M_Hole")
        mb.box((tx + 3.76, y, top + 4.0), (0.05, 3.2, 3.2), "M_Hole")
    chip(mb, -12.0, 5.0, top, 3.0, 2.5, 1.0, 2)  # transistor (SOT-23 style)
    mb.box_z0(-12.0, -4.0, top, 5.0, 2.6, 2.6, "M_Plastic_Black")  # flyback diode body
    passives(mb, [(-17.0, 6.0), (-17.0, -6.0), (-8.0, 9.0)], top)
    mb.build(col, root)
    smd_led(col, root, "power", -17.0, 0.0, top, "#ff3020")
    smd_led(col, root, "status", -8.0, -9.0, top, "#38e05a")
    for pid, c in zip(ids, contacts):
        make_pin(pid, root, col, c, direction="down", pitch_mm=PITCH)
    for pid, y in (("NO", 5.0), ("COM", 0.0), ("NC", -5.0)):
        side_pin(col, root, pid, (tx + 3.75, y, top + 4.0), "+x")
    meta = [{"id": "VCC", "label": "VCC", "type": "power", "voltage": 5}, {"id": "GND", "label": "GND", "type": "gnd", "voltage": 0},
            {"id": "IN", "label": "IN", "type": "digital", "voltage": 5},
            {"id": "NO", "label": "NO", "type": "terminal", "voltage": 250}, {"id": "COM", "label": "COM", "type": "terminal", "voltage": 250},
            {"id": "NC", "label": "NC", "type": "terminal", "voltage": 250}]
    return root, dict(category="actuators", name="Relay module 1-channel 5 V", budget="module", pins=meta,
                      fidelity="behavioural", properties={"trigger": "high", "coil_v": 5, "contact_a": 10})


# --------------------------------------------------------------------------- servo

def _cable(mb, x0, y0, z0, x1, colors, pitch=1.0, width=0.9):
    """Flat ribbon of wires along X from x0 to x1 (lying on z0)."""
    n = len(colors)
    for i, c in enumerate(colors):
        y = y0 + (i - (n - 1) / 2) * pitch
        mb.box(((x0 + x1) / 2, y, z0), (abs(x1 - x0), width, width), c)


def _female_housing(mb, x_open, y, z, n, axis="-x"):
    """n-way female Dupont housing lying flat, openings facing -X at x_open. Returns contact points."""
    L = 14.0
    cx = x_open + L / 2
    mb.box((cx, y, z), (L, n * PITCH, PITCH), "M_Plastic_Black")
    pts = []
    for i in range(n):
        yy = y + (i - (n - 1) / 2) * PITCH
        mb.box((x_open - 0.01, yy, z), (0.05, 1.0, 1.0), "M_Hole")
        pts.append((x_open, yy, z))
    return pts


def build_servo(part_id="servo_sg90", tex_dir=None):
    """SG90-style micro servo standing upright; origin = body bottom centre.
    `anim_horn` rotates about z, 0..180 deg (90 = centre); cable ends in a 3-pin female housing."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    bw, bd, bh = 22.8, 12.2, 22.7
    body = MeshBuilder("body")
    body.box_z0(0, 0, 0, bw, bd, bh, "M_Servo_Blue")
    body.box_z0(0, 0, 15.9, 32.2, bd, 2.5, "M_Servo_Blue")  # mounting ears
    for sx in (-1, 1):
        body.cylinder((sx * 13.9, 0, 17.15), 1.0, 2.6, "M_Hole", segments=10, smooth=False)
    sx_ = bw / 2 - 5.9  # output shaft offset
    body.cylinder((sx_, 0, bh + 2.0), 5.9, 4.0, "M_Servo_Blue", segments=24)
    body.cylinder((sx_ - 6.5, 0, bh + 1.0), 3.0, 2.0, "M_Servo_Blue", segments=16)
    body.cylinder((sx_, 0, bh + 4.0 + 1.0), 2.4, 2.0, "M_Plastic_White", segments=16)  # spline
    img = label_texture(f"{part_id}_label", 16.0, 7.0, ["MICRO SERVO", "9g"], tex_dir, bg="#2a62c9", fg="#f0f0f0", px=256)
    textured(f"M_{part_id}_Label", img, 0.0, 0.4)
    body.decal((-1.0, -bd / 2 - 0.01, 8.0), (16.0, 7.0), f"M_{part_id}_Label", facing="-y")
    # cable out of the -X side near the bottom, along -X to the connector
    _cable(body, -bw / 2, 0, 2.0, -bw / 2 - 60.0, ["M_Wire_Brown", "M_Wire_Red", "M_Wire_Orange"])
    contacts = _female_housing(body, -bw / 2 - 74.0, 0, 2.0, 3)
    body.build(col, root)
    hz = bh + 6.0
    horn = MeshBuilder("anim_horn")
    horn.cylinder((sx_, 0, hz + 0.8), 3.5, 1.6, "M_Plastic_White", segments=16)
    horn.box((sx_, 0, hz + 0.6), (32.0, 5.0, 1.2), "M_Plastic_White")  # double arm
    for i in (-3, -2, -1, 1, 2, 3):
        horn.cylinder((sx_ + i * 4.6, 0, hz + 1.22), 0.5, 0.05, "M_Hole", segments=8, smooth=False)
    horn.build(col, root, origin_mm=(sx_, 0, hz), cirku_anim="rotate", axis="z", min=0.0, max=180.0)
    ids = ["GND", "VCC", "SIG"]
    for pid, c in zip(ids, contacts):
        side_pin(col, root, pid, c, "-x")
    meta = [{"id": "GND", "label": "GND (brown)", "type": "gnd", "voltage": 0},
            {"id": "VCC", "label": "VCC (red)", "type": "power", "voltage": 5},
            {"id": "SIG", "label": "SIG (orange)", "type": "digital", "voltage": 5}]
    return root, dict(category="actuators", name="Micro servo 9 g (SG90 compatible)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"min_pulse_us": 500, "max_pulse_us": 2400, "range_deg": 180,
                                                          "speed_s_per_60deg": 0.1})


# --------------------------------------------------------------------------- buzzers

def build_buzzer(part_id="buzzer_active", active=True, tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    r, h, z0 = 6.0, 9.5 if active else 8.0, 0.5
    body = MeshBuilder("body")
    body.cylinder((0, 0, z0 + h / 2), r, h, "M_Plastic_Black", segments=28)
    if not active:  # the active one keeps its seal sticker over the hole
        body.cylinder((0, 0, z0 + h + 0.01), 1.0, 0.04, "M_Hole", segments=12, smooth=False)  # sound hole
    if active:  # sealed sticker on top
        img = label_texture(f"{part_id}_sticker", 10.0, 10.0, ["+", "REMOVE SEAL", "AFTER WASHING"], tex_dir,
                            bg="#f2f2ee", fg="#202020", px=256, size=1.0)
        textured(f"M_{part_id}_Sticker", img, 0.0, 0.6)
        body.decal((0, 0, z0 + h + 0.02), (8.0, 8.0), f"M_{part_id}_Sticker", facing="+z")
    else:  # open bottom shows a green PCB
        body.cylinder((0, 0, z0 + 0.3), r - 0.6, 0.6, "M_PCB_Green", segments=28, smooth=False)
    body.build(col, root)
    legs = MeshBuilder("legs")
    span = 3 * PITCH
    for x, extra in ((span / 2, 1.0), (-span / 2, 0.0)):
        legs.cylinder((x, 0, (z0 - LEG_BELOW) / 2 + 0.3), 0.3, LEG_BELOW + z0 + 0.6, "M_Metal_Tin", segments=6)
    legs.build(col, root)
    make_pin("positive", root, col, (span / 2, 0, -LEG_BELOW), direction="down")
    make_pin("negative", root, col, (-span / 2, 0, -LEG_BELOW), direction="down")
    meta = [{"id": "positive", "label": "+", "type": "digital", "voltage": 5}, {"id": "negative", "label": "-", "type": "gnd", "voltage": 0}]
    props = {"kind": "active", "tone_hz": 2300} if active else {"kind": "passive", "resonant_hz": 2700}
    name = "Buzzer (active, beeps on DC)" if active else "Buzzer (passive, needs a tone)"
    return root, dict(category="actuators", name=name, budget="passive", pins=meta, fidelity="behavioural",
                      properties=props)


# --------------------------------------------------------------------------- pump and fan

def _wire_pair(mb, x0, y0, z0, x1, colors=("M_Wire_Red", "M_Wire_Black")):
    for i, c in enumerate(colors):
        y = y0 + (0.8 if i == 0 else -0.8)
        mb.cylinder(((x0 + x1) / 2, y, z0), 0.6, abs(x1 - x0), c, segments=6, rot_deg=(0, 90, 0))
        mb.cylinder((x1 - 2.0, y, z0), 0.3, 4.0, "M_Metal_Tin", segments=6, rot_deg=(0, 90, 0))
    return [(x1 - 4.0, y0 + 0.8, z0), (x1 - 4.0, y0 - 0.8, z0)]


def build_pump(part_id="pump_mini", tex_dir=None):
    """Mini submersible pump (3-5 V) lying on its side; origin = bottom centre. Wire ends point -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    r, L = 12.0, 33.0
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, r), r, L, "M_Plastic_Black", segments=28, rot_deg=(0, 90, 0))
    mb.cylinder((L / 2 + 2.0, 0, r), r * 0.8, 4.0, "M_Plastic_White", segments=24, rot_deg=(0, 90, 0))  # inlet cap
    for i in range(6):
        a = math.radians(i * 60)
        mb.box((L / 2 + 4.05, r * 0.45 * math.cos(a), r + r * 0.45 * math.sin(a)), (0.05, 2.0, 1.0), "M_Hole")
    mb.cylinder((L / 2 - 6.0, 0, 2 * r + 4.0), 3.8, 8.0, "M_Plastic_Black", segments=16)  # outlet
    mb.cylinder((L / 2 - 6.0, 0, 2 * r + 8.05), 2.5, 0.1, "M_Hole", segments=16, smooth=False)
    contacts = _wire_pair(mb, -L / 2, 0, r, -L / 2 - 40.0)
    mb.build(col, root)
    for pid, c in zip(("positive", "negative"), contacts):
        side_pin(col, root, pid, c, "-x")
    meta = [{"id": "positive", "label": "+ (red)", "type": "power", "voltage": 5},
            {"id": "negative", "label": "- (black)", "type": "gnd", "voltage": 0}]
    return root, dict(category="actuators", name="Mini water pump 3-5 V", budget="module", pins=meta,
                      fidelity="behavioural", properties={"flow_l_per_h": 100, "current_a": 0.2, "lift_m": 0.8})


def build_fan(part_id="fan_5v_40mm", tex_dir=None):
    """40 x 40 x 10 mm fan lying flat; `anim_rotor` spins about z (continuous)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    s, t = 40.0, 10.0
    frame = MeshBuilder("frame")
    wall = 1.6
    for (cx, cy, sx, sy) in ((0, s / 2 - wall / 2, s, wall), (0, -s / 2 + wall / 2, s, wall),
                             (s / 2 - wall / 2, 0, wall, s), (-s / 2 + wall / 2, 0, wall, s)):
        frame.box_z0(cx, cy, 0, sx, sy, t, "M_Plastic_Black")
    for sx in (-1, 1):
        for sy in (-1, 1):  # corner blocks with screw holes
            frame.box_z0(sx * (s / 2 - 3.5), sy * (s / 2 - 3.5), 0, 7.0, 7.0, t, "M_Plastic_Black")
            frame.cylinder((sx * 16.0, sy * 16.0, t + 0.01), 1.6, 0.05, "M_Hole", segments=10, smooth=False)
    frame.cylinder((0, 0, 1.0), 7.0, 2.0, "M_Plastic_Black", segments=20)  # motor mount
    for a in (45, 135, 225, 315):  # struts
        frame.box((9.5 * math.cos(math.radians(a)) * 1.4, 9.5 * math.sin(math.radians(a)) * 1.4, 1.0), (14.0, 1.4, 2.0),
                  "M_Plastic_Black", rot_deg=(0, 0, a))
    contacts = _wire_pair(frame, -s / 2, -s / 2 + 5.0, 4.0, -s / 2 - 35.0)
    frame.build(col, root)
    rotor = MeshBuilder("anim_rotor")
    rotor.cylinder((0, 0, t / 2 + 0.5), 6.5, t - 3.0, "M_Plastic_Black", segments=20)
    img = label_texture(f"{part_id}_label", 10.0, 10.0, ["DC 5V", "0.1A"], tex_dir, bg="#141414", fg="#d8d8d8", px=128)
    textured(f"M_{part_id}_Label", img, 0.0, 0.5)
    rotor.decal((0, 0, t - 1.99), (9.0, 9.0), f"M_{part_id}_Label", facing="+z")
    for i in range(7):
        a = i * 360 / 7
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        rotor.box((12.5 * ca, 12.5 * sa, t / 2 + 0.5), (12.0, 7.0, 0.8), "M_Plastic_Black", rot_deg=(25, 0, a))
    rotor.build(col, root, origin_mm=(0, 0, t / 2), cirku_anim="rotate", axis="z", min=0.0, max=360.0, continuous=True)
    for pid, c in zip(("positive", "negative"), contacts):
        side_pin(col, root, pid, c, "-x")
    meta = [{"id": "positive", "label": "+ (red)", "type": "power", "voltage": 5},
            {"id": "negative", "label": "- (black)", "type": "gnd", "voltage": 0}]
    return root, dict(category="actuators", name="Fan 5 V 40 mm", budget="module", pins=meta,
                      fidelity="behavioural", properties={"rpm": 6000, "current_a": 0.1})


_ = (header_down, pins)
