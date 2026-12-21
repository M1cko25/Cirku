"""Raspberry Pi HATs and the 40-pin GPIO breakout (9.14, ADR-094): Sense HAT, 3-relay HAT, motor driver
HAT (PCA9685 + TB6612) and the breadboard breakout. Generic names, no logos (ADR-004).

HAT frame: 65 x 56.5 mm, origin = PCB underside centre (like the shields), +X along the 65 mm side, the
40-pin header along +Y, centred on x = 0 at y = 23.23 (pins 1, 3, ...) and 25.77 (pins 2, 4, ...), exactly
where the Pi 4 B / Pi 5 models (`boards/pi.py`) have it once the HAT is shifted 10 mm towards -X. The
female socket hangs 8.5 mm under the PCB, so a HAT sitting on a Pi is 11 mm above the Pi's board top
(2.5 mm header plastic + 8.5 mm socket) and its origin is `[-0.010, 0.0151, 0]` in the Pi's local
(glTF) coordinates (`PI_HAT_ORIGIN` in `packages/parts/src/mounting.ts`).

The `pin_<id>` empties of a HAT's header pins sit at the socket entry (under the PCB, pointing down);
terminals use side pins. The breakout is not mounted on the Pi: two rows of 20 legs go into a breadboard
and a ribbon cable (drawn as a short stub) joins them to the Pi header (`mount.ribbon`).
"""
import os

from .boards.devboards import uniq
from .boards.pi import ALT, GPIO40
from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection, planar_uv
from .materials import emit_material, textured
from .module import chip, passives, screw_terminal, side_pin, smd_led
from .pin_header import add_header
from .texture2d import Layout

T = 1.6
W, H = 65.0, 56.5
HOLES = [(-29.0, -24.5), (29.0, -24.5), (-29.0, 24.5), (29.0, 24.5)]
ROW_IN, ROW_OUT = 23.23, 25.77  # header rows (odd pins, even pins), HAT frame
WHITE = "#f4f4f0"
MASK_HEX = {"M_PCB_Blue": "#0f6f8f", "M_PCB_Green": "#1f6b3a", "M_PCB_Black": "#1a1a1a",
            "M_PCB_Purple": "#5b2a86", "M_PCB_Red": "#a3231f"}

NAMES = [GPIO40[n] for n in range(1, 41)]
IDS = uniq(NAMES)  # 3V3_1, 5V_1, GPIO2, 5V_2, ... (the Pi manifests' ids, physical order)
COL = {pid: i // 2 for i, pid in enumerate(IDS)}
ROW = {pid: (ROW_IN if i % 2 == 0 else ROW_OUT) for i, pid in enumerate(IDS)}


def header_xy(pid):
    return (COL[pid] - 9.5) * PITCH, ROW[pid]


def header_pin_meta(pid):
    """part.json pin of a header pin the HAT uses: GND passive (a `gnd` pin would force its net to 0 V,
    ADR-066), supplies are loads, signals digital at 3.3 V."""
    name = GPIO40[IDS.index(pid) + 1]
    if name == "GND":
        return {"id": pid, "label": "GND", "type": "passive", "voltage": 0, "direction": "ground"}
    if name in ("3V3", "5V"):
        return {"id": pid, "label": name, "type": "power", "voltage": 3.3 if name == "3V3" else 5,
                "direction": "input"}
    kind, alt = ALT.get(name, ("digital", None))
    kind = kind if kind in ("i2c",) else "digital"
    return {"id": pid, "label": f"{name} ({alt})" if alt else name, "type": kind, "voltage": 3.3}


def _silk(part_id, mask, tex_dir, title, subtitle, extra=None):
    lay = Layout((-W / 2, -H / 2, W / 2, H / 2), background=MASK_HEX[mask])
    for x, y in HOLES:
        lay.disc(x, y, 2.4, "#c9ccce")
        lay.disc(x, y, 1.6, "#101010")
    lay.text(0, 14.0, title, 3.0, WHITE)
    lay.text(0, 10.4, subtitle, 1.5, WHITE)
    lay.text(0, 20.4, "40-PIN HEADER", 0.9, WHITE)
    if extra:
        extra(lay)
    return lay.render(os.path.join(tex_dir, f"{part_id}_board.png"), 2048)


def _base(part_id, mask, tex_dir, title, subtitle, used, extra=None):
    """PCB with silkscreen, the female socket under it and the header contact empties for `used` ids."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board")
    img = _silk(part_id, mask, tex_dir, title, subtitle, extra)
    textured(f"M_{part_id}_Board", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, W, H, T, mask)
    top = MeshBuilder("pcb_top")
    top.quad((0, 0, T + 0.005), (W, H), f"M_{part_id}_Board")
    pcb.build(col, root)
    ob = top.build(col, root)
    planar_uv(ob, rect_mm=(-W / 2, -H / 2, W / 2, H / 2))
    parts = MeshBuilder("components")
    # 2 x 20 female socket under the PCB (body 8.5 mm tall, holes on its underside)
    parts.box_z0(0, (ROW_IN + ROW_OUT) / 2, -8.5, 20 * PITCH, 2 * PITCH, 8.5, "M_Plastic_Black")
    for pid in IDS:
        x, y = header_xy(pid)
        parts.quad((x, y, -8.51), (1.0, 1.0), "M_Hole")
    for x, y in HOLES:
        parts.cylinder((x, y, -5.5), 1.4, 11.0, "M_Metal_Brass", segments=10)  # standoff
    return col, root, parts


def _pins(col, root, used):
    for pid in used:
        x, y = header_xy(pid)
        make_pin(pid, root, col, (x, y, -8.5), direction="down")
    return [header_pin_meta(p) for p in used]


def _mount_spec(used, uses=None, shares=None, ribbon=False):
    spec = {"header": "pi_40pin", "voltage": 3.3, "headerPins": list(used)}
    if uses:
        spec["uses"] = uses
    if shares:
        spec["shares"] = shares
    if ribbon:
        spec["ribbon"] = True
    return spec


def _meta(name, pins, mount, info, properties, description, budget="large_board", fidelity="behavioural",
          connectivity=None):
    meta = dict(category="shields", name=name, budget=budget, pins=pins, fidelity=fidelity,
                properties=properties, mount=mount, info=info, description=description)
    if connectivity:
        meta["connectivity"] = connectivity
    return meta


def _info(function, notes, package="Raspberry Pi HAT (40-pin, Pi 4 B / Pi 5)"):
    return {"function": function, "package": package, "notes": notes}


# --------------------------------------------------------------------------- Sense HAT

STICK_KEYS = ["UP", "DOWN", "LEFT", "RIGHT", "ENTER"]
MATRIX_PITCH = 5.0
MATRIX_CY = -3.0


def build_sense_hat(part_id="hat_sense", tex_dir=None):
    """8x8 RGB LED matrix (64 `light_px<i>` meshes, pixel (x, y) = index y * 8 + x, (0, 0) at the corner
    nearest the header on the -X side), a 5-way joystick (`ctrl_key_*` press meshes) and the sensor chips."""
    used = ["3V3_1", "5V_1", "GPIO2", "GPIO3", "GND_1"]

    def extra(lay):
        lay.text(-24.0, 9.5, "HUM/TEMP", 0.9, WHITE)
        lay.text(-24.0, -17.0, "PRESS", 0.9, WHITE)
        lay.text(-24.0, -24.5, "IMU", 0.9, WHITE)
        lay.text(24.0, -8.6, "STICK", 0.9, WHITE)
        lay.rect(0, MATRIX_CY, 8 * MATRIX_PITCH + 3.0, 8 * MATRIX_PITCH + 3.0, "#0a0a0a")

    col, root, parts = _base(part_id, "M_PCB_Black", tex_dir, "SENSE HAT", "8x8 RGB + SENSORS", used, extra)
    # LED matrix: a black plate with 64 pixel windows
    plate_z = T
    parts.box_z0(0, MATRIX_CY, plate_z, 8 * MATRIX_PITCH + 2.0, 8 * MATRIX_PITCH + 2.0, 1.2, "M_Plastic_Black")
    # sensor chips: humidity/temperature, pressure, IMU
    chip(parts, -24.0, 5.5, T, 2.0, 2.0, h=0.8, legs_per_side=2)
    chip(parts, -24.0, -13.0, T, 3.0, 3.0, h=0.9, legs_per_side=3)
    chip(parts, -24.0, -20.5, T, 3.6, 3.6, h=0.9, legs_per_side=3)
    chip(parts, -24.0, 20.0, T, 6.0, 4.0, h=1.0, legs_per_side=5)  # the matrix / joystick MCU
    passives(parts, [(-19.0, 5.5), (-19.0, -13.0), (-19.0, -20.5), (-19.0, 20.0), (-28.5, 5.5)], T)
    # joystick base
    jx, jy, jz = 24.0, -17.0, T
    parts.box_z0(jx, jy, jz, 10.0, 10.0, 3.0, "M_Metal_Steel")
    smd_led(col, root, "power", -28.0, 14.0, T, "#38e05a")
    parts.build(col, root)
    for i in range(64):
        px, py = i % 8, i // 8
        x = (px - 3.5) * MATRIX_PITCH
        y = MATRIX_CY + (3.5 - py) * MATRIX_PITCH
        emit_material(f"px{i}", "#ffffff")
        m = MeshBuilder(f"light_px{i}")
        m.box_z0(x, y, plate_z + 1.2, 3.4, 3.4, 0.05, f"M_Emit_px{i}")
        m.build(col, root, channel="rgb", index=i)
    top_z = jz + 3.0
    key_pos = {"UP": (jx, jy + 3.3, 3.0, 3.0), "DOWN": (jx, jy - 3.3, 3.0, 3.0),
               "LEFT": (jx - 3.3, jy, 3.0, 3.0), "RIGHT": (jx + 3.3, jy, 3.0, 3.0)}
    for name in STICK_KEYS:
        cap = MeshBuilder(f"ctrl_key_{name}")
        if name == "ENTER":
            cap.cylinder((jx, jy, top_z + 0.9), 1.8, 1.8, "M_Plastic_Red", segments=16)
            org = (jx, jy, top_z)
        else:
            x, y, sx, sy = key_pos[name]
            cap.box_z0(x, y, top_z, sx, sy, 1.6, "M_Plastic_Black")
            org = (x, y, top_z)
        cap.build(col, root, origin_mm=org, cirku_ctrl="press", axis="z", min=-0.4, max=0.0)
    pins = _pins(col, root, used)
    uses = {"GPIO2": "I2C data (matrix, sensors)", "GPIO3": "I2C clock (matrix, sensors)"}
    mount = _mount_spec(used, uses=uses, shares=["GPIO2", "GPIO3"])
    info = _info(
        "8x8 RGB LED matrix, 5-way joystick, temperature / humidity, pressure and a 9-axis motion sensor on the Pi's I2C bus 1. "
        "The sense_hat Python library (SenseHat(), set_pixel(s), show_message, show_letter, get_temperature, get_humidity, get_pressure, "
        "get_orientation, get_accelerometer_raw, stick.get_events) works on the Pi's Python, and smbus2 sees the real chips.",
        ["I2C addresses: 0x46 matrix and joystick controller, 0x5F HTS221 (humidity, temperature), 0x5C LPS25H (pressure), 0x6A LSM9DS1 accelerometer and gyroscope, 0x1C magnetometer.",
         "Temperature and humidity follow the world environment where the HAT stands (room sliders and sensor curves apply). Pressure is the property pressure_hpa (1013.25 hPa).",
         "The motion sensor follows how the Pi is placed in the scene: flat reads 1 g on Z, pitch 0, roll 0. Tilt or turn the Pi to change it (read when the simulation starts).",
         "Click the joystick in the 3D view while the simulation runs: UP, DOWN, LEFT, RIGHT and the middle button ENTER (press).",
         "The matrix is 5-bit colour like the real one; pixel (0, 0) is the corner nearest the header on the left, x grows to the right, y towards the USB ports (rotation 0).",
         "Needs the Pi's 5 V (the HAT is dark and silent without it)."])
    return root, _meta("Sense HAT (8x8 RGB matrix + sensors)", pins, mount, info,
                       {"pressure_hpa": 1013.25},
                       "Pi HAT with an 8x8 RGB LED matrix, a 5-way joystick and environment and motion sensors on I2C.")


# --------------------------------------------------------------------------- 3-relay HAT

RELAY_HAT = [("K1", "GPIO26"), ("K2", "GPIO20"), ("K3", "GPIO21")]


def build_relay_hat(part_id="hat_relay_3ch", tex_dir=None):
    """Three relays on BCM 26, 20 and 21, each with an LED and a 3-way screw terminal (COM, NO, NC)."""
    used = ["5V_1", "GND_1", "GPIO26", "GPIO20", "GPIO21"]
    xs = [-20.0, 0.0, 20.0]

    def extra(lay):
        for x, (k, g) in zip(xs, RELAY_HAT):
            lay.text(x, -3.0, f"{k} {g.replace('GPIO', 'BCM ')}", 1.2, WHITE)
            lay.text(x, -20.0, "NC  NO  COM", 0.8, WHITE)

    col, root, parts = _base(part_id, "M_PCB_Blue", tex_dir, "3 RELAY HAT", "BCM 26  20  21", used, extra)
    terms = []
    for x, (k, g) in zip(xs, RELAY_HAT):
        parts.box_z0(x, 4.0, T, 15.5, 19.0, 15.5, "M_Plastic_Blue")  # relay cube
        pts = screw_terminal(parts, x, -22.0, T, 3, facing="-y", pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue")
        terms.append((k, pts))
        smd_led(col, root, k.lower(), x, -9.0, T, "#38e05a")
    # transistor drivers and diodes
    passives(parts, [(x + d, -14.0) for x in xs for d in (-4.0, 0.0, 4.0)], T)
    parts.build(col, root)
    pins = _pins(col, root, used)
    for k, pts in terms:
        # contact order along +X is the opening order: NC, NO, COM as silkscreened -> COM is the right one
        for suffix, pt in zip(("NC", "NO", "COM"), pts):
            pid = f"{k}_{suffix}"
            side_pin(col, root, pid, pt, "-y")
            pins.append({"id": pid, "label": f"{k} {suffix}", "type": "terminal", "voltage": 250})
    uses = {g: f"relay {k}" for k, g in RELAY_HAT}
    mount = _mount_spec(used, uses=uses)
    info = _info(
        "Three 5 V relays on BCM 26 (K1), 20 (K2) and 21 (K3), like the usual 3-channel relay HAT. Each relay has COM, NO and NC on a screw terminal.",
        ["Active low, like the usual board: the relay closes COM to NO when the GPIO is LOW (property trigger: set it to high for an active-high board).",
         "In RPi.GPIO: GPIO.setup(26, GPIO.OUT, initial=GPIO.HIGH) keeps it off, GPIO.output(26, GPIO.LOW) switches K1 on. A pin that is still an input leaves the relay off.",
         "The coils are fed from the Pi's 5 V and ground."])
    return root, _meta("3-relay HAT", pins, mount, info,
                       {"trigger": "low", "coil_v": 5, "contact_a": 10},
                       "Pi HAT with three relays on BCM 26, 20 and 21 (active low).")


# --------------------------------------------------------------------------- motor driver HAT

def build_motor_hat(part_id="hat_motor_pca9685", tex_dir=None):
    """PCA9685 + TB6612 motor driver: screw terminals for the motor supply (VM, GND), M1 and M2."""
    used = ["3V3_1", "5V_1", "GPIO2", "GPIO3", "GND_1"]

    def extra(lay):
        lay.text(-22.5, -14.0, "VM  GND", 0.9, WHITE)
        lay.text(-2.5, -14.0, "M1 A B", 0.9, WHITE)
        lay.text(17.5, -14.0, "M2 A B", 0.9, WHITE)
        lay.text(-14.0, 4.0, "PCA9685", 0.9, WHITE)
        lay.text(8.0, 4.0, "TB6612", 0.9, WHITE)
        lay.text(0, -3.5, "I2C 0x60", 1.2, WHITE)

    col, root, parts = _base(part_id, "M_PCB_Purple", tex_dir, "MOTOR HAT", "2 DC / 1 STEPPER", used, extra)
    chip(parts, -14.0, 9.0, T, 9.7, 4.4, h=1.1, legs_per_side=10)   # PWM controller (28 pin)
    chip(parts, 8.0, 9.0, T, 8.0, 5.0, h=1.2, legs_per_side=6)      # H-bridge driver
    parts.cylinder((-27.0, 8.0, T + 3.5), 3.2, 7.0, "M_Cap_Blue", segments=16)  # bulk capacitor on VM
    passives(parts, [(-20.0, 3.0), (-8.0, 3.0), (2.0, 3.0), (14.0, 3.0), (20.0, 9.0), (20.0, 12.0)], T)
    smd_led(col, root, "power", 27.0, 6.0, T, "#38e05a")
    terms = [("VM", "VM_GND", -22.5), ("M1_A", "M1_B", -2.5), ("M2_A", "M2_B", 17.5)]
    pts_all = []
    for a, b, x in terms:
        pts = screw_terminal(parts, x, -22.0, T, 2, facing="-y", pitch=5.0, depth=7.5, height=10.0,
                             mat="M_Plastic_Blue" if a == "VM" else "M_Plastic_Black")
        pts_all.append((a, b, pts))
    parts.build(col, root)
    pins = _pins(col, root, used)
    labels = {"VM": "VM +", "VM_GND": "VM -"}
    for a, b, pts in pts_all:
        for pid, pt in zip((a, b), pts):
            side_pin(col, root, pid, pt, "-y")
            pins.append({"id": pid, "label": labels.get(pid, pid.replace("_", " ")),
                         "type": "power" if pid == "VM" else ("passive" if pid == "VM_GND" else "terminal"),
                         "voltage": 12 if pid == "VM" else (0 if pid == "VM_GND" else 12),
                         **({"direction": "input"} if pid == "VM" else {}),
                         **({"direction": "ground"} if pid == "VM_GND" else {})})
    uses = {"GPIO2": "I2C data (PCA9685)", "GPIO3": "I2C clock (PCA9685)"}
    mount = _mount_spec(used, uses=uses, shares=["GPIO2", "GPIO3"])
    info = _info(
        "PCA9685 16-channel PWM controller on I2C 0x60 driving a TB6612 dual H-bridge: two DC motors (M1, M2) or one stepper motor (both channels). "
        "The adafruit_motorkit library works as on the Adafruit DC and Stepper HAT: MotorKit().motor1.throttle = 0.5, MotorKit().stepper1.onestep().",
        ["Motor supply on VM / VM -: 4.5 V to 12 V. The motors run from it (about 0.5 V is lost in the bridge). Logic is powered from the Pi's 5 V.",
         "A DC motor goes on M1 A / M1 B (or M2); throttle > 0 puts the voltage on A, throttle < 0 on B, 0 brakes, None lets it coast.",
         "A stepper has its two coils on M1 (coil A) and M2 (coil B): stepper1.onestep(direction, style) with SINGLE, DOUBLE, INTERLEAVE or MICROSTEP.",
         "PCA9685 channels as adafruit_motorkit uses them: M1 PWM 8, A input 9, B input 10; M2 PWM 13, A input 11, B input 12. Another address (property i2c_address) stands for a re-soldered board."])
    # the VM ground is the Pi ground (the HAT shares it)
    connectivity = {"kind": "groups", "groups": [["GND_1", "VM_GND"]]}
    return root, _meta("Motor driver HAT (PCA9685 + TB6612)", pins, mount, info,
                       {"i2c_address": "0x60", "drop_v": 0.5},
                       "Pi HAT with a PCA9685 and a TB6612 for two DC motors or one stepper (I2C 0x60).",
                       connectivity=connectivity)


# --------------------------------------------------------------------------- 40-pin GPIO breakout

BK_L, BK_W = 52.5, 17.0
LEG_ROW = 3.81  # legs +-3.81 mm from the centre line: 7.62 mm apart, they straddle the breadboard gap
LEG_BELOW = 3.6


def build_gpio_breakout(part_id="hat_gpio_breakout", tex_dir=None):
    """T-cobbler style breakout: a PCB with two rows of 20 legs for a breadboard, a 2x20 box header with
    a ribbon cable to the Pi. Origin = PCB underside centre; legs end 3.6 mm below (like the DIP parts).
    Odd Pi pins are on the -Y row (the +Z row of a DIP), even pins on the +Y row."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board")
    lay = Layout((-BK_L / 2, -BK_W / 2, BK_L / 2, BK_W / 2), background="#1a1a1a")
    lay.text(0, 0, "GPIO 40", 1.4, WHITE)
    for pid in IDS:
        i = IDS.index(pid)
        x = (i // 2 - 9.5) * PITCH
        odd = i % 2 == 0
        name = GPIO40[i + 1]
        short = {"GND": "GND", "3V3": "3V3", "5V": "5V"}.get(name, name.replace("GPIO", ""))
        lay.text(x, -6.2 if odd else 6.2, short, 0.9, WHITE, rot=90)
    img = lay.render(os.path.join(tex_dir, f"{part_id}_board.png"), 2048)
    textured(f"M_{part_id}_Board", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, BK_L, BK_W, T, "M_PCB_Black")
    top = MeshBuilder("pcb_top")
    top.quad((0, 0, T + 0.005), (BK_L, BK_W), f"M_{part_id}_Board")
    pcb.build(col, root)
    ob = top.build(col, root)
    planar_uv(ob, rect_mm=(-BK_L / 2, -BK_W / 2, BK_L / 2, BK_W / 2))
    parts = MeshBuilder("components")
    contacts = {}
    legs = MeshBuilder("legs")
    for i, pid in enumerate(IDS):
        x = (i // 2 - 9.5) * PITCH
        y = -LEG_ROW if i % 2 == 0 else LEG_ROW
        legs.box_z0(x, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + T + 1.0, "M_Metal_Gold")
        contacts[pid] = (x, y, -LEG_BELOW)
    legs.build(col, root)
    # box header for the ribbon: black body with the gold pins inside, the IDC socket on top, the cable leaves +Y
    x0 = -9.5 * PITCH
    parts.box_z0(0, 0, T, 20 * PITCH + 3.0, 2 * PITCH + 3.0, 8.5, "M_Plastic_Black")
    parts.box_z0(0, 0, T + 8.5, 20 * PITCH + 1.0, 2 * PITCH + 1.0, 1.0, "M_Plastic_Grey")  # IDC cover
    parts.box_z0(0, BK_W / 2 + 22.0, T + 8.9, 20 * PITCH + 0.6, 44.0, 0.7, "M_Plastic_Grey")  # ribbon cable
    parts.box_z0(0, BK_W / 2 + 22.0, T + 9.6, 1.2, 44.0, 0.05, "M_Wire_Red")  # pin-1 stripe
    parts.box_z0(x0, 0, T + 9.6, 1.2, 4.0, 0.05, "M_Wire_Red")
    parts.build(col, root)
    for pid, c in contacts.items():
        make_pin(pid, root, col, c, direction="down")
    pins = []
    for pid in IDS:
        meta = header_pin_meta(pid)
        # a breakout leg is a plain conductor: no supply or ground behaviour of its own
        pins.append({"id": pid, "label": meta["label"], "type": "passive" if meta["type"] in ("power",) else meta["type"],
                     "voltage": meta["voltage"], **({"direction": "ground"} if meta.get("direction") == "ground" else {})})
    mount = _mount_spec(IDS, ribbon=True)
    info = _info(
        "T-cobbler style GPIO breakout: a 40-pin ribbon cable from the Pi's header to a small board that sits across the breadboard's centre gap, so every Pi pin is on its own breadboard column.",
        ["Mount it on the Pi (the ribbon): every leg joins the Pi pin of the same name (GPIO17, 5V_1, GND_1 ...). It does not sit on the Pi: it keeps its own place and goes on a breadboard.",
         "Odd physical pins (1, 3, 5 ... 39) are on one row of legs and even pins (2, 4 ... 40) on the other, in the same column as their neighbour: pin 11 (GPIO17) and pin 12 (GPIO18) share a column, one row each side of the gap.",
         "Pins are silkscreened by name (GPIO numbers are BCM). Two 3.3 V, two 5 V and eight GND pins as on the Pi."],
        package="Breadboard breakout, 2 x 20 legs, 40-pin ribbon")
    return root, _meta("40-pin GPIO breakout (breadboard)", pins, mount, info, {},
                       "T-cobbler style breakout: puts the Pi's 40 header pins on a breadboard by name through a ribbon.",
                       budget="small_board", fidelity="logic-level")
