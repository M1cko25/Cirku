"""ESP32 / ESP8266 expansion base boards (9.13, ADR-093): the 38-pin ESP32 DevKit base, the NodeMCU
base and the ESP32-CAM-MB USB programmer base. Generic names, no logos (ADR-004).

The DevKit plugs INTO the base: the base is the host. Origin = PCB underside centre (like the Uno
and the shields), female sockets 8.5 mm tall on the 1.6 mm board, so the seated DevKit's origin
(its seating plane) is 10.1 mm above the base origin (`SOCKET_HEADER_TOP_Y`). The socket rows sit
at the same positions as the DevKit's pin rows, so a mounted board lines up with no offset.

Each GPIO of the DevKit gets a G-V-S 3-pin header just outside its socket (S nearest the socket),
the DC jack and a 2-way screw terminal are on the +X end, the rails header (GND, 5 V, 3.3 V) on the
-X end. The `pin_<id>` empties are the G-V-S, terminal, jack and rail contacts (the sockets carry
the DevKit's own pins, which join the base pins through the DevKit's `mount` block).
"""
import os

from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection, planar_uv
from .materials import textured
from .module import screw_terminal, side_pin, smd_led
from .pin_header import add_header
from .texture2d import Layout

T = 1.6
WHITE = "#f4f4f0"
MASK_HEX = {"M_PCB_Blue": "#0f6f8f", "M_PCB_Green": "#1f6b3a", "M_PCB_Black": "#1a1a1a",
            "M_PCB_Purple": "#5b2a86", "M_PCB_Red": "#a3231f"}

# DevKit 30-pin rows (see boards/devboards.py): pin i of a row is at x = 17.7 - 2.54 i.
ESP32_LEFT = ["EN", "VP", "VN", "D34", "D35", "D32", "D33", "D25", "D26", "D27", "D14", "D12", "D13", "GND_1", "VIN"]
ESP32_RIGHT = ["D23", "D22", "TX0", "RX0", "D21", "D19", "D18", "D5", "TX2", "RX2", "D4", "D2", "D15", "GND_2", "3V3"]
ESP32_NOT_GPIO = {"EN", "GND_1", "GND_2", "VIN", "3V3"}
# NodeMCU rows (48 mm board, pins from x = 18).
NODEMCU_LEFT = ["A0", "RSV_1", "RSV_2", "SD3", "SD2", "SD1", "CMD", "SD0", "CLK", "GND_1", "3V3_1", "EN", "RST", "GND_2", "VIN"]
NODEMCU_RIGHT = ["D0", "D1", "D2", "D3", "D4", "3V3_2", "GND_3", "D5", "D6", "D7", "D8", "RX", "TX", "GND_4", "3V3_3"]
NODEMCU_GPIO = {"A0", "SD3", "SD2", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "RX", "TX"}

ROW_Y = {"esp32": 12.7, "nodemcu": 11.43}
FIRST_PIN_X = {"esp32": 17.7, "nodemcu": 18.0}


def _sig_meta(pid, label=None):
    analog = pid in ("VP", "VN", "D32", "D33", "D34", "D35", "A0")
    return {"id": pid, "label": label or pid, "type": "analog" if analog else "digital", "voltage": 3.3}


def _silk(part_id, mask, tex_dir, L, W, title, subtitle, labels, extra=None):
    lay = Layout((-L / 2, -W / 2, L / 2, W / 2), background=MASK_HEX[mask])
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (L / 2 - 3.0), sy * (W / 2 - 3.0)
            lay.disc(x, y, 2.4, "#c9ccce")
            lay.disc(x, y, 1.6, "#101010")
    lay.text(0, 0, title, 3.0, WHITE)
    lay.text(0, -3.6, subtitle, 1.5, WHITE)
    for x, y, s, rot in labels:
        lay.text(x, y, s, 1.0, WHITE, rot=rot)
    if extra:
        extra(lay)
    return lay.render(os.path.join(tex_dir, f"{part_id}_board.png"), 2048)


def _pcb(part_id, col, root, mask, tex_dir, L, W, title, subtitle, labels, extra=None):
    img = _silk(part_id, mask, tex_dir, L, W, title, subtitle, labels, extra)
    textured(f"M_{part_id}_Board", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, L, W, T, mask)
    top = MeshBuilder("pcb_top")
    top.quad((0, 0, T + 0.005), (L, W), f"M_{part_id}_Board")
    pcb.build(col, root)
    ob = top.build(col, root)
    planar_uv(ob, rect_mm=(-L / 2, -W / 2, L / 2, W / 2))


def _dc_jack(parts, x, y):
    """Barrel jack on the +X edge, opening towards +X. Returns the (centre, sleeve) contact points."""
    parts.box_z0(x - 3.0, y, T, 14.0, 9.0, 11.0, "M_Plastic_Black")
    parts.box_z0(x + 3.9, y, T + 3.0, 0.2, 6.5, 6.5, "M_Hole")
    parts.box_z0(x - 3.0, y, T + 11.0, 8.0, 5.0, 0.4, "M_Metal_Steel")
    zc = T + 5.5
    return (x + 4.0, y - 1.6, zc), (x + 4.0, y + 1.6, zc)


def _gvs(parts, pin_pts, pid, x, row_y, outward):
    """G-V-S header outside the socket row: S nearest the socket. Contacts: S = `pid`, `pid_V`, `pid_G`."""
    if outward > 0:  # +y: S, V, G run towards +y
        pts = add_header(parts, (x, row_y + 6.35, T), cols=3, axis="y", kind="male", male_below=0.5)
        pin_pts[pid], pin_pts[f"{pid}_V"], pin_pts[f"{pid}_G"] = pts
    else:  # -y: first pin is G (outermost), then V, then S
        pts = add_header(parts, (x, row_y - 6.35 - 2 * PITCH, T), cols=3, axis="y", kind="male", male_below=0.5)
        pin_pts[f"{pid}_G"], pin_pts[f"{pid}_V"], pin_pts[pid] = pts


def _power_pins():
    return [
        {"id": "DC_IN", "label": "DC IN +", "type": "power", "voltage": 12, "direction": "input"},
        {"id": "TERM_VIN", "label": "VIN +", "type": "power", "voltage": 12, "direction": "input"},
        {"id": "GND_JACK", "label": "DC IN -", "type": "passive", "voltage": 0, "direction": "ground"},
        {"id": "TERM_GND", "label": "VIN -", "type": "passive", "voltage": 0, "direction": "ground"},
        {"id": "5V", "label": "5V", "type": "power", "voltage": 5, "direction": "output"},
        {"id": "3V3", "label": "3V3", "type": "power", "voltage": 3.3, "direction": "output"},
        {"id": "GND_1", "label": "GND", "type": "passive", "voltage": 0, "direction": "ground"},
    ]


def _build_gpio_base(part_id, family, tex_dir, left, right, gpio_ids, mask, title, subtitle, vin_range, name,
                     headline, notes):
    n_left = len(left)
    L = 84.0 if family == "esp32" else 72.0
    W = 62.0
    ry = ROW_Y[family]
    x0 = FIRST_PIN_X[family]
    # socket slots: the DevKit pins, plus (ESP32) two spare slots at each end for the 38-pin DevKit
    spare = 2 if family == "esp32" else 0
    slots = n_left + (2 * spare if family == "esp32" else 0)
    sock_x0 = x0 - (n_left - 1 + spare) * PITCH  # first slot, lowest x
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board")
    labels = []
    pin_pts = {}
    gnd_pins = ["GND_1", "GND_JACK", "TERM_GND"]
    v_pins = ["5V"]
    parts = MeshBuilder("components")
    sock_pts = []

    for row_y, pids, outward in ((ry, left, 1), (-ry, right, -1)):
        pts = add_header(parts, (sock_x0, row_y, T), cols=slots, kind="female")
        sock_pts.append(pts)
        for i, pid in enumerate(pids):
            x = x0 - i * PITCH
            if pid in gpio_ids:
                _gvs(parts, pin_pts, pid, x, row_y, outward)
                labels.append((x, row_y + outward * 3.6, pid, 90))
                gnd_pins.append(f"{pid}_G")
                v_pins.append(f"{pid}_V")
    labels.append((-L / 2 + 6.0, ry + 3.0, "G V S", 0))

    # power in: DC jack and a 2-way screw terminal on the +X end, rails header on the -X end
    jack_centre, jack_sleeve = _dc_jack(parts, L / 2 - 1.0, -17.0)
    term_pts = screw_terminal(parts, L / 2 - 4.0, 15.0, T, 2, facing="+x", pitch=5.0, depth=7.5, height=10.0,
                              mat="M_Plastic_Blue")
    rails = add_header(parts, (-L / 2 + 9.0, -PITCH, T), cols=3, axis="y", kind="male", male_below=0.5)
    smd_led(col, root, "power", L / 2 - 20.0, 0.0, T, "#ff3020")
    parts.build(col, root)

    def extra(lay):
        lay.text(L / 2 - 12.0, -26.0, f"DC {vin_range[0]}-{vin_range[1]} V", 1.3, WHITE)
        lay.text(L / 2 - 12.0, 24.0, "VIN + / -", 1.3, WHITE)
        lay.text(-L / 2 + 9.0, 5.5, "GND 5V 3V3", 1.1, WHITE, rot=90)

    _pcb(part_id, col, root, mask, tex_dir, L, W, title, subtitle, labels, extra)

    # contacts
    for pid, c in pin_pts.items():
        make_pin(pid, root, col, c, direction="up")
    side_pin(col, root, "DC_IN", jack_centre, "+x")
    side_pin(col, root, "GND_JACK", jack_sleeve, "+x")
    side_pin(col, root, "TERM_VIN", term_pts[0], "+x")
    side_pin(col, root, "TERM_GND", term_pts[1], "+x")
    # rails header runs along +y: GND, 5V, 3V3
    for pid, c in zip(("GND_1", "5V", "3V3"), rails):
        make_pin(pid, root, col, c, direction="up")

    pins = _power_pins()
    for pid in pin_pts:
        if pid.endswith("_V"):
            pins.append({"id": pid, "label": "V", "type": "passive", "voltage": 5})
        elif pid.endswith("_G"):
            pins.append({"id": pid, "label": "G", "type": "passive", "voltage": 0, "direction": "ground"})
        else:
            pins.append(_sig_meta(pid))
    connectivity = {"kind": "groups", "groups": [["DC_IN", "TERM_VIN"], gnd_pins, v_pins]}
    info = {"function": headline, "package": f"{name} expansion base", "notes": notes}
    meta = dict(category="shields", name=name, budget="large_board", pins=pins, fidelity="logic-level",
                properties={"regulator": True, "vin_range": list(vin_range), "dropout_v": 1.0,
                            "outputs": [5.0, 3.3], "family": family},
                mount=None, info=info, connectivity=connectivity, description=headline,
                )
    meta["expected_pins"] = [p["id"] for p in pins]
    return root, meta


def build_esp32_base(part_id="base_esp32_38", tex_dir=None):
    gpio = {p for p in ESP32_LEFT + ESP32_RIGHT if p not in ESP32_NOT_GPIO}
    return _build_gpio_base(
        part_id, "esp32", tex_dir, ESP32_LEFT, ESP32_RIGHT, gpio, "M_PCB_Blue", "ESP32 EXPANSION BASE",
        "38-pin, G-V-S breakout", (6, 16), "ESP32 expansion base (38-pin)",
        "Expansion base for the ESP32 DevKit: every GPIO as a G-V-S 3-pin header (ground, 5 V, signal), a DC jack and a screw terminal for 6-16 V in, and a 5 V and a 3.3 V rail. The DevKit plugs into the two socket rows.",
        ["The DevKit mounts INTO the base (the base is the host). The 38-pin base also takes the 30-pin ESP32 DevKit V1 (header esp32_devkit_30), which sits in the middle of the sockets.",
         "S is the GPIO (D4 is the S pin of the D4 header), V is the 5 V rail, G is ground.",
         "Power in: DC jack or screw terminal (6-16 V, both are the same net). A regulator makes the 5 V rail and the 3.3 V rail; the mounted DevKit takes both from the base (its VIN is the 5 V rail). Without input power the rails are off and the mounted board is unpowered.",
         "Servos and 5 V modules on a G-V-S header are powered from the 5 V rail, not from the DevKit's USB."],
        )


def build_nodemcu_base(part_id="base_nodemcu", tex_dir=None):
    return _build_gpio_base(
        part_id, "nodemcu", tex_dir, NODEMCU_LEFT, NODEMCU_RIGHT, NODEMCU_GPIO, "M_PCB_Green", "NODEMCU BASE",
        "G-V-S breakout, 6-24 V in", (6, 24), "NodeMCU base board",
        "Base board for the ESP8266 NodeMCU: the usable GPIOs (A0, D0-D8, RX, TX, SD2, SD3) as G-V-S 3-pin headers, a DC jack and a screw terminal for 6-24 V in, and a 5 V and a 3.3 V rail. The NodeMCU plugs into the two socket rows.",
        ["The NodeMCU mounts INTO the base (the base is the host); header nodemcu_30.",
         "S is the GPIO (D1 is the S pin of the D1 header), V is the 5 V rail, G is ground. The flash pins SD0, SD1, CMD and CLK have no header.",
         "Power in: DC jack or screw terminal (6-24 V, both are the same net). The base makes the 5 V rail and the 3.3 V rail; the mounted NodeMCU takes both from the base (its VIN is the 5 V rail). Without input power the mounted board is unpowered."],
        )


def build_esp32cam_mb(part_id="base_esp32cam_mb", tex_dir=None):
    """USB programmer base: the ESP32-CAM sits on two 8-pin sockets (0.9 in apart), a micro USB socket and a
    serial chip give it 5 V and the upload serial lines. The ESP32-CAM part is a later job (cameras)."""
    L, W = 44.0, 27.0
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="board")
    parts = MeshBuilder("components")
    row_y = 11.43
    sx0 = -3.5 * PITCH
    left = add_header(parts, (sx0, row_y, T), cols=8, kind="female")
    right = add_header(parts, (sx0, -row_y, T), cols=8, kind="female")
    # micro USB on the -X end, serial chip, reset/IO0 buttons
    parts.box_z0(-L / 2 + 2.0, 0, T, 7.5, 7.5, 2.6, "M_Metal_Steel")
    parts.box_z0(-L / 2 - 0.5, 0, T + 0.7, 0.05, 5.0, 1.2, "M_Hole")
    parts.box_z0(-L / 2 + 12.0, 0, T, 5.0, 5.0, 1.0, "M_Chip")
    parts.box_z0(L / 2 - 6.0, 6.0, T, 3.5, 6.0, 1.6, "M_Metal_Steel")
    parts.box_z0(L / 2 - 6.0, -6.0, T, 3.5, 6.0, 1.6, "M_Metal_Steel")
    smd_led(col, root, "power", L / 2 - 14.0, 0.0, T, "#ff3020")
    parts.build(col, root)

    def extra(lay):
        lay.text(-4.0, 6.0, "CAM USB BASE", 1.8, WHITE)
        lay.text(L / 2 - 6.0, 10.5, "RST", 0.9, WHITE)
        lay.text(L / 2 - 6.0, -10.5, "IO0", 0.9, WHITE)

    _pcb(part_id, col, root, "M_PCB_Black", tex_dir, L, W, "ESP32-CAM BASE", "USB programmer", [], extra)
    # ESP32-CAM-style socket order: left 5V GND IO12 IO13 IO15 IO14 IO2 IO4; right 3V3 IO16 IO0 GND VCC U0R U0T GND
    contacts = {"5V": left[0], "GND_1": left[1], "IO0": right[2], "U0R": right[5], "U0T": right[6]}
    for pid, c in contacts.items():
        make_pin(pid, root, col, c, direction="up")
    pins = [
        {"id": "5V", "label": "5V", "type": "power", "voltage": 5, "direction": "output"},
        {"id": "GND_1", "label": "GND", "type": "passive", "voltage": 0, "direction": "ground"},
        {"id": "IO0", "label": "IO0", "type": "digital", "voltage": 3.3},
        {"id": "U0R", "label": "U0R", "type": "digital", "voltage": 3.3},
        {"id": "U0T", "label": "U0T", "type": "digital", "voltage": 3.3},
    ]
    info = {"function": "USB programmer base for the ESP32-CAM: the camera board plugs into two 8-pin socket rows, the micro USB socket gives it 5 V, and a serial chip with auto-reset lets it upload and open Serial like a normal board.",
            "package": "ESP32-CAM-MB",
            "notes": ["Header esp32cam_mb. The ESP32-CAM part comes with the camera job; it declares the mount (5V, GND_1, U0R, U0T, IO0 map to the base pins of the same name).",
                      "USB power is implicit, like on the other boards: the 5 V pin is always on."]}
    meta = dict(category="shields", name="ESP32-CAM-MB USB base", budget="small_board", pins=pins,
                fidelity="logic-level", properties={"family": "esp32-cam"}, mount=None, info=info,
                description="USB programmer base for the ESP32-CAM.")
    return root, meta
