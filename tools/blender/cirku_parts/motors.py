"""Wave 4 motors and drivers: 130 DC motor, TT gear motor with wheel, L298N dual H-bridge module,
12 V solenoid lock.

Moving parts are `anim_` meshes (origin = pivot / rest position). Loose-wire parts have their pins at
the tinned wire tips (side pins, +Z = the way the wire leaves).
"""
import math

from .common import PITCH, MeshBuilder, make_root, part_collection
from .materials import textured
from .module import (Silk, chip, header_up, passives, pcb, pin_meta, pins, screw_terminal, side_pin, smd_led,
                     wire_leads)
from .texture2d import label_texture

MOTOR_META = [("positive", "power", 6, "+ (red)"), ("negative", "gnd", 0, "- (black)")]


def _can_motor(mb, x0, y, z, L=27.5, r=10.0, shaft_len=8.0, axis_sign=1):
    """130-size can lying along X from x0 (back) to x0 + L (front). Returns (front x, back x)."""
    s = axis_sign
    mb.cylinder((x0 + s * L / 2, y, z), r, L, "M_Metal_Steel", segments=24, rot_deg=(0, 90, 0))
    mb.cylinder((x0 - s * 1.5, y, z), r * 0.9, 3.0, "M_Plastic_White", segments=24, rot_deg=(0, 90, 0))  # end cap
    mb.cylinder((x0 + s * (L + 1.0), y, z), 3.2, 2.0, "M_Metal_Steel", segments=16, rot_deg=(0, 90, 0))  # bearing boss
    for sy in (-1, 1):  # solder tabs on the end cap
        mb.box((x0 - s * 3.3, y + sy * 4.0, z + 5.0), (0.6, 2.0, 3.0), "M_Metal_Tin")
    return x0 + s * (L + 2.0), x0 - s * 3.0


def build_motor_130(part_id="motor_130", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    r, L = 10.0, 27.5
    mb = MeshBuilder("body")
    front, back = _can_motor(mb, -L / 2, 0, r)
    tips = wire_leads(mb, back - 0.5, 0, r + 5.0, 40.0, gap=8.0)
    mb.build(col, root)
    shaft = MeshBuilder("anim_shaft")
    shaft.cylinder((front + 4.0, 0, r), 1.0, 8.0, "M_Metal_Steel", segments=10, rot_deg=(0, 90, 0))
    shaft.build(col, root, origin_mm=(front, 0, r), cirku_anim="rotate", axis="x", min=0.0, max=360.0, continuous=True)
    for (pid, *_), c in zip(MOTOR_META, tips):
        side_pin(col, root, pid, c, "-x")
    return root, dict(category="actuators", name="DC motor 130 size (3-6 V)", budget="module", pins=pin_meta(MOTOR_META),
                      fidelity="behavioural", properties={"v_nominal": 3.0, "rpm_no_load": 12000, "stall_a": 0.8})


def build_tt_motor(part_id="tt_motor", tex_dir=None):
    """Yellow TT gearbox motor (1:48) with a 65 mm wheel on its output shaft (axis Y).
    Origin = where the wheel touches the ground; `anim_wheel` spins about Y."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    R = 32.5          # wheel radius
    zc = R            # shaft height
    gl, gw, gh = 37.0, 18.8, 22.5
    gx = 0.0
    mb = MeshBuilder("body")
    mb.box((gx + 5.0, 0, zc), (gl, gh, gw), "M_Plastic_Yellow")  # gearbox (shaft near its -X end)
    mb.box((gx + 5.0, 0, zc + gw / 2 + 1.5), (8.0, 4.0, 3.0), "M_Plastic_Yellow")  # mounting lug
    for sx in (-1, 1):
        mb.cylinder((gx + 5.0 + sx * 8.0, 0, zc), 1.6, gh + 0.1, "M_Hole", segments=10, rot_deg=(90, 0, 0), smooth=False)
    front, back = _can_motor(mb, gx + 5.0 + gl / 2 + 25.0, 0, zc, L=25.0, r=10.0, axis_sign=-1)
    mb.box((gx + 5.0 + gl / 2 + 1.0, 0, zc), (2.0, 15.0, 20.0), "M_Plastic_Yellow")  # motor clip
    tips = wire_leads(mb, back + 0.5, 0, zc + 5.0, 30.0, gap=8.0, axis="+x")
    mb.build(col, root)
    wheel = MeshBuilder("anim_wheel")
    wy = -(gh / 2 + 3.0 + 13.0)  # wheel outside the gearbox on -Y
    wheel.cylinder((0, wy, zc), R, 26.0, "M_Rubber", segments=32, rot_deg=(90, 0, 0))
    wheel.cylinder((0, wy - 13.05, zc), R - 6.0, 0.2, "M_Plastic_Yellow", segments=32, rot_deg=(90, 0, 0), smooth=False)
    wheel.cylinder((0, wy + 13.05, zc), R - 6.0, 0.2, "M_Plastic_Yellow", segments=32, rot_deg=(90, 0, 0), smooth=False)
    for i in range(6):  # spokes on the outer face
        a = math.radians(i * 60)
        wheel.box((math.cos(a) * 13.0, wy - 13.2, zc + math.sin(a) * 13.0), (14.0, 0.3, 3.0), "M_Plastic_Yellow",
                  rot_deg=(0, -i * 60, 0))
    wheel.cylinder((0, wy - 13.3, zc), 4.0, 0.4, "M_Plastic_Yellow", segments=16, rot_deg=(90, 0, 0))
    wheel.cylinder((0, -(gh / 2 + 1.5), zc), 2.7, 3.0, "M_Plastic_White", segments=12, rot_deg=(90, 0, 0))  # shaft
    wheel.build(col, root, origin_mm=(0, wy, zc), cirku_anim="rotate", axis="y", min=0.0, max=360.0, continuous=True)
    for (pid, *_), c in zip(MOTOR_META, tips):
        side_pin(col, root, pid, c, "+x")
    return root, dict(category="actuators", name="TT gear motor 1:48 with wheel", budget="module", pins=pin_meta(MOTOR_META),
                      fidelity="behavioural",
                      properties={"v_nominal": 6.0, "gear_ratio": 48, "rpm_no_load": 200, "wheel_d_mm": 65, "stall_a": 1.0})


def build_l298n(part_id="l298n", tex_dir=None):
    """Red L298N dual H-bridge module: heatsink, motor terminals on +-X, power terminal on -Y, logic header up."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="driver")
    w, d = 43.0, 43.0
    silk = Silk(w, d, "M_PCB_Red")
    for (x, y) in ((-w / 2 + 3.0, d / 2 - 3.0), (w / 2 - 3.0, d / 2 - 3.0), (-w / 2 + 3.0, -d / 2 + 3.0), (w / 2 - 3.0, -d / 2 + 3.0)):
        silk.hole(x, y, 1.5)
    silk.text(-w / 2 + 9.0, 13.0, "OUT1", 1.0)
    silk.text(-w / 2 + 9.0, -1.0, "OUT2", 1.0)
    silk.text(w / 2 - 9.0, 13.0, "OUT4", 1.0)
    silk.text(w / 2 - 9.0, -1.0, "OUT3", 1.0)
    silk.text(-10.0, -d / 2 + 10.5, "12V GND 5V", 1.0)
    ids_logic = ["ENA", "IN1", "IN2", "IN3", "IN4", "ENB"]
    lx = [8.5 + (i - 2.5) * PITCH for i in range(6)]
    for pid, x in zip(ids_logic, lx):
        silk.text(x, -d / 2 + 6.5, pid, 0.7, rot=90.0)
    top = pcb(col, root, part_id, w, d, silk, tex_dir, z0=0.0)
    mb = MeshBuilder("components")
    left = screw_terminal(mb, -w / 2 + 4.0, 6.0, top, 2, facing="-x")
    right = screw_terminal(mb, w / 2 - 4.0, 6.0, top, 2, facing="+x")
    power = screw_terminal(mb, -10.0, -d / 2 + 4.0, top, 3, facing="-y")
    logic = header_up(mb, lx, -d / 2 + 2.0, top)
    # heatsink with fins, L298 standing in front of it
    hx, hy = 0.0, 14.0
    mb.box_z0(hx, hy, top, 23.0, 4.0, 25.0, "M_Aluminium")
    for i in range(7):
        mb.box_z0(hx - 10.5 + i * 3.5, hy + 5.0, top, 1.2, 6.0, 25.0, "M_Aluminium")
    mb.box_z0(hx, hy - 3.5, top + 3.0, 20.0, 3.0, 10.0, "M_Chip")
    for i in range(15):
        mb.box_z0(hx - 8.4 + i * 1.2, hy - 4.0, top, 0.5, 0.4, 3.2, "M_Metal_Tin")
    for (cx, cy) in ((-12.0, -5.0), (12.0, -5.0)):  # electrolytics
        mb.cylinder((cx, cy, top + 6.0), 3.15, 12.0, "M_Cap_Blue", segments=20)
        mb.cylinder((cx, cy, top + 12.01), 2.6, 0.04, "M_Metal_Steel", segments=20, smooth=False)
    mb.box_z0(0.0, -5.0, top, 6.5, 6.0, 2.3, "M_Chip")  # 78M05
    mb.box_z0(-5.5, -d / 2 + 6.0, top, 2.5, 5.0, 8.5, "M_Plastic_Black")  # 5V-EN jumper
    chip(mb, 6.0, 4.0, top, 3.0, 2.0, 1.0, 2)
    passives(mb, [(-3.0, 3.0), (-3.0, 6.0), (15.0, -10.0)], top)
    mb.build(col, root)
    smd_led(col, root, "power", 18.0, -14.0, top, "#ff3020")
    for pid, c in zip(("OUT2", "OUT1"), left):
        side_pin(col, root, pid, c, "-x")
    for pid, c in zip(("OUT3", "OUT4"), right):
        side_pin(col, root, pid, c, "+x")
    for pid, c in zip(("VS", "GND", "V5"), power):
        side_pin(col, root, pid, c, "-y")
    pins(col, root, ids_logic, logic, direction="up")
    meta = pin_meta([("OUT1", "terminal", 12), ("OUT2", "terminal", 12), ("OUT3", "terminal", 12), ("OUT4", "terminal", 12),
                     ("VS", "power", 12, "12V"), ("GND", "gnd", 0), ("V5", "power", 5, "5V"),
                     ("ENA", "pwm", 5), ("IN1", "digital", 5), ("IN2", "digital", 5), ("IN3", "digital", 5),
                     ("IN4", "digital", 5), ("ENB", "pwm", 5)])
    return root, dict(category="drivers", name="L298N dual motor driver", budget="module", pins=meta, fidelity="behavioural",
                      properties={"vs_range": [5, 35], "i_max_a": 2.0, "drop_v": 2.0, "en_jumpers": True})


def build_solenoid_lock(part_id="solenoid_lock_12v", tex_dir=None):
    """Cabinet solenoid lock lying flat; slanted latch pokes out of +X and retracts (`anim_latch`, translate x)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    L, W, H = 54.0, 41.0, 27.0
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, L, W, 1.2, "M_Metal_Steel")  # base plate
    mb.box_z0(-4.0, 0, 1.2, 38.0, 26.0, H - 1.2, "M_Metal_Steel")  # coil frame
    mb.cylinder((-4.0, 0, H * 0.55), 10.5, 34.0, "M_Plastic_Black", segments=24, rot_deg=(0, 90, 0))  # coil
    for sy in (-1, 1):
        for sx in (-1, 1):
            mb.cylinder((sx * (L / 2 - 4.0), sy * (W / 2 - 4.0), 1.21), 1.8, 0.05, "M_Hole", segments=12, smooth=False)
    mb.box_z0(L / 2 - 4.0, 0, 1.2, 8.0, 20.0, 16.0, "M_Metal_Steel")  # latch guide
    img = label_texture(f"{part_id}_label", 30.0, 12.0, ["DC 12V", "0.6A"], tex_dir, bg="#f2f2ee", fg="#202020", px=256)
    textured(f"M_{part_id}_Label", img, 0.0, 0.5)
    mb.decal((-4.0, 0, H + 0.01), (30.0, 12.0), f"M_{part_id}_Label", facing="+z")
    tips = wire_leads(mb, -L / 2 + 2.0, 0, 6.0, 60.0, gap=2.0)
    mb.build(col, root)
    latch = MeshBuilder("anim_latch")
    lx = L / 2
    latch.box_z0(lx + 4.0, 0, 3.0, 8.0, 12.0, 11.0, "M_Metal_Steel")
    latch.box((lx + 8.0, 0, 8.5), (0.05, 11.0, 10.0), "M_Plastic_Grey")  # face
    latch.build(col, root, origin_mm=(lx, 0, 3.0), cirku_anim="translate", axis="x", min=-10.0, max=0.0)
    for (pid, *_), c in zip(MOTOR_META, tips):
        side_pin(col, root, pid, c, "-x")
    meta = pin_meta([("positive", "power", 12, "+ (red)"), ("negative", "gnd", 0, "- (black)")])
    return root, dict(category="actuators", name="Solenoid lock 12 V", budget="module", pins=meta, fidelity="behavioural",
                      properties={"v_nominal": 12, "current_a": 0.6, "stroke_mm": 10, "fail": "locked_when_off"})
