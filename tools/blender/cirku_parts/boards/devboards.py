"""Wave 3 boards: ESP32 DevKit V1 (30-pin), ESP8266 dev board (NodeMCU v2 style), ESP-01,
RP2040 Pico / Pico W, Nano, Pro Mini. (Mega 2560 is in mega.py.)

Breadboard boards lie flat with two rows of male header pins pointing down (module.py convention:
seating plane z = 0 on the breadboard, tips 6 mm below, pins -Z). Rows run along X; the "top" end of
the board as printed on its pinout (antenna / USB) is +X, the left pin row seen from above is +Y.
No logos or brand wordmarks (ADR-004): silkscreen text is generic ("ESP32 DEV BOARD", "NANO compatible").
Component positions are close approximations of the common boards; pin orders follow their pinouts.
"""
import math
from collections import Counter

from ..common import PITCH, MeshBuilder, make_root, part_collection
from ..materials import emit_material, textured
from ..module import LEG_BELOW, SPACER, T, Silk, chip, passives, pcb, pins, side_pin
from ..texture2d import Layout, label_texture


def uniq(ids):
    """Give repeated pin names (GND, 3V3) suffixes _1, _2... in order; keep labels separately."""
    c = Counter(ids)
    seen = Counter()
    out = []
    for i in ids:
        if c[i] > 1:
            seen[i] += 1
            out.append(f"{i}_{seen[i]}")
        else:
            out.append(i)
    return out


def safe_id(label):
    return label.replace("~", "").replace(" ", "_").replace("/", "_").replace("+", "P").replace("-", "_")


class Board:
    def __init__(self, part_id, L, W, mask, title, tex_dir, voltage=3.3, px=1024):
        self.part_id, self.L, self.W, self.mask, self.tex_dir = part_id, L, W, mask, tex_dir
        self.col = part_collection(part_id)
        self.root = make_root(part_id, self.col, cirku_class="board")
        self.silk = Silk(L, W, mask)
        self.title = title
        self.voltage = voltage
        self.px = px
        self.rows = []    # (ids, labels, xs, y)
        self.side = []    # (id, label, loc, axis)
        self.mb = MeshBuilder("components")
        self.top = SPACER + T

    def row(self, labels, y, x_start=None, label_side=None, label_size=0.9):
        """Pin row along -X from x_start (default: centred). Labels drawn inside the board."""
        n = len(labels)
        if x_start is None:
            x_start = (n - 1) / 2 * PITCH
        xs = [x_start - i * PITCH for i in range(n)]
        ids = [safe_id(lb) for lb in labels]
        self.rows.append([ids, labels, xs, y])
        side = label_side if label_side is not None else (-1 if y > 0 else 1)
        for lb, x in zip(labels, xs):
            self.silk.pad(x, y, 0.85)
            self.silk.text(x, y + side * 2.6, lb, label_size, rot=90)
        return xs

    def finish_silk(self):
        return pcb(self.col, self.root, self.part_id, self.L, self.W, self.silk, self.tex_dir, px=self.px)

    def headers(self):
        mb = self.mb
        for ids, labels, xs, y in self.rows:
            cx = (max(xs) + min(xs)) / 2
            mb.box_z0(cx, y, 0, max(xs) - min(xs) + PITCH, PITCH, SPACER, "M_Plastic_Black")
            for x in xs:
                mb.box_z0(x, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + SPACER + T + 1.0, "M_Metal_Gold")

    def build(self):
        self.mb.build(self.col, self.root)
        all_ids = [i for r in self.rows for i in r[0]] + [s[0] for s in self.side]
        final = uniq(all_ids)
        it = iter(final)
        meta = []
        for ids, labels, xs, y in self.rows:
            fids = [next(it) for _ in ids]
            pins(self.col, self.root, fids, [(x, y, -LEG_BELOW) for x in xs])
            meta += [self.pin_meta(f, lb) for f, lb in zip(fids, labels)]
        for (sid, lb, loc, axis) in self.side:
            fid = next(it)
            side_pin(self.col, self.root, fid, loc, axis)
            meta.append(self.pin_meta(fid, lb))
        return meta

    def pin_meta(self, pid, label):
        u = label.upper()
        v = self.voltage
        if u.startswith("GND") or u == "AGND":
            t, vv = "gnd", 0
        elif u in ("3V3", "3.3V", "VCC"):
            t, vv = "power", 3.3 if v < 4 else 5
        elif u in ("5V", "VBUS", "VSYS", "VIN", "RAW"):
            t, vv = "power", 5
        elif u in ("SDA", "SCL") or u.endswith(("SDA", "SCL")):
            t, vv = "i2c", v
        elif (u.startswith("A") and u[1:].isdigit()) or u in ("VP", "VN", "ADC_VREF", "AREF"):
            t, vv = "analog", v
        elif u.startswith("RSV") or u == "NC":
            t, vv = "nc", 0
        else:
            t, vv = "digital", v
        return {"id": pid, "label": label, "type": t, "voltage": vv}

    # ------------------------------------------------------------------ parts on the board

    def usb(self, kind, x_edge, y=0.0, toward=-1):
        """USB connector overhanging the board edge at x_edge (toward = -1: opening faces -X)."""
        w, d, h = {"micro": (7.5, 5.6, 2.6), "mini": (9.0, 7.7, 4.0), "c": (7.3, 9.0, 3.2)}[kind]
        x = x_edge - toward * (w / 2 - 1.0)
        self.mb.box_z0(x, y, self.top, w, d, h, "M_Metal_Steel")
        self.mb.box((x + toward * w / 2 - 0.01 * toward, y, self.top + h / 2), (0.05, d * 0.7, h * 0.45), "M_Hole")

    def button(self, name, x, y, size=(3.5, 6.0)):
        """SMD tactile switch: body in components, cap as a press control."""
        self.mb.box_z0(x, y, self.top, size[0], size[1], 1.6, "M_Metal_Steel")
        c = MeshBuilder(f"ctrl_{name}")
        z = self.top + 1.6
        c.box_z0(x, y, z, size[0] * 0.5, size[1] * 0.4, 0.8, "M_Plastic_Black")
        c.build(self.col, self.root, origin_mm=(x, y, z), cirku_ctrl="press", axis="z", min=-0.2, max=0.0)

    def led(self, name, x, y, lit):
        emit_material(name, lit)
        m = MeshBuilder(f"light_{name}")
        m.box_z0(x, y, self.top, 1.6, 0.8, 0.5, f"M_Emit_{name}")
        m.build(self.col, self.root, channel="single")

    def antenna_silk(self, cx, cy, w, h, horizontal=True, color="#d9b35a"):
        """Meander PCB antenna drawn in the silkscreen."""
        n = 6
        for i in range(n):
            x = cx - w / 2 + (i + 0.5) * w / n
            self.silk.line(x, cy - h / 2, x, cy + h / 2, 0.35, color)
            if i < n - 1:
                y = cy + h / 2 if i % 2 == 0 else cy - h / 2
                self.silk.line(x, y, x + w / n, y, 0.35, color)

    def rf_module(self, x, y, mod_w, mod_l, shield_l, label, antenna_toward=1):
        """Wi-Fi module (ESP-WROOM / ESP-12 style): small PCB, metal shield, antenna area at +X."""
        mb = self.mb
        mb.box_z0(x, y, self.top, mod_l, mod_w, 0.8, "M_PCB_Black")
        sx = x - antenna_toward * (mod_l - shield_l) / 2
        mb.box_z0(sx, y, self.top + 0.8, shield_l - 0.6, mod_w - 1.0, 2.4, "M_Metal_Tin")
        img = label_texture(f"{self.part_id}_shield", shield_l - 2.0, mod_w - 3.0, label, self.tex_dir,
                            bg="#c9ccce", fg="#4a4c4f", px=256)
        textured(f"M_{self.part_id}_Shield", img, 0.4, 0.35)
        mb.decal((sx, y, self.top + 3.21), (shield_l - 2.0, mod_w - 3.0), f"M_{self.part_id}_Shield", facing="+z")
        # antenna meander drawn on a decal over the module PCB end
        ax = x + antenna_toward * (shield_l / 2)
        al = mod_l - shield_l
        lay = Layout((0, 0, al, mod_w), background="#151515")
        n = 7
        for i in range(n):
            yy = (i + 0.5) * mod_w / n
            lay.line(0.6, yy, al - 0.6, yy, 0.4, "#c9a24a")
            if i < n - 1:
                xx = al - 0.6 if i % 2 == 0 else 0.6
                lay.line(xx, yy, xx, yy + mod_w / n, 0.4, "#c9a24a")
        aimg = lay.render(f"{self.tex_dir}/{self.part_id}_antenna.png", 256)
        textured(f"M_{self.part_id}_Antenna", aimg, 0.0, 0.5)
        mb.decal((ax, y, self.top + 0.81), (al, mod_w), f"M_{self.part_id}_Antenna", facing="+z")


def _done(b, name, family, mcu, extra_props=None, fidelity="cycle-accurate", mount=None):
    meta = b.build()
    props = {"mcu": mcu, "family": family, "logic_v": b.voltage}
    props.update(extra_props or {})
    budget = "large_board" if b.L > 70 else "small_board"
    out = dict(category="boards", name=name, budget=budget, pins=meta, fidelity=fidelity, properties=props)
    if mount:
        # Boards that plug into a base board (9.13, ADR-093): every pin joins the base pin of its name
        # (or the one pinMap names); the base powers the board (`hostPowered`).
        out["mount"] = dict(header=mount["header"], voltage=b.voltage, headerPins=[p["id"] for p in meta],
                           pinMap=mount["pinMap"], hostPowered=True)
    return b.root, out


# --------------------------------------------------------------------------- ESP32 DevKit V1 (30 pin)

def build_esp32_devkit(part_id="esp32_devkit_v1", tex_dir=None):
    L, W = 51.4, 28.3
    b = Board(part_id, L, W, "M_PCB_Black", "ESP32 DEV BOARD", tex_dir)
    left = ["EN", "VP", "VN", "D34", "D35", "D32", "D33", "D25", "D26", "D27", "D14", "D12", "D13", "GND", "VIN"]
    right = ["D23", "D22", "TX0", "RX0", "D21", "D19", "D18", "D5", "TX2", "RX2", "D4", "D2", "D15", "GND", "3V3"]
    x0 = L / 2 - 8.0
    b.row(left, 12.7, x0)
    b.row(right, -12.7, x0)
    for (x, y) in ((-L / 2 + 2.0, 9.5), (-L / 2 + 2.0, -9.5), (L / 2 - 2.0, 9.5), (L / 2 - 2.0, -9.5)):
        b.silk.hole(x, y, 1.0)
    b.silk.text(-6.0, 0.0, "ESP32 DEV BOARD", 1.6)
    b.silk.text(-L / 2 + 7.0, 6.5, "EN", 0.9)
    b.silk.text(-L / 2 + 7.0, -6.5, "BOOT", 0.9)
    b.top = b.finish_silk()
    b.headers()
    b.rf_module(L / 2 - 12.0, 0, 18.0, 25.5, 17.6, ["WIFI+BT", "MODULE"])
    b.usb("micro", -L / 2, 0)
    b.button("en", -L / 2 + 7.0, 9.0, (3.0, 4.0))
    b.button("boot", -L / 2 + 7.0, -9.0, (3.0, 4.0))
    chip(b.mb, -10.0, 4.0, b.top, 5.0, 5.0, 1.0, 4)     # USB-serial
    chip(b.mb, -12.0, -5.0, b.top, 3.0, 3.0, 1.0, 2)    # regulator
    passives(b.mb, [(-4.0, 6.0), (-4.0, -6.0), (-2.0, 8.0), (-15.0, 0.0), (-6.0, 0.0)], b.top)
    b.led("power", -3.0, -9.0, "#ff3020")
    b.led("gpio2", -3.0, 9.0, "#2a7aff")
    return _done(b, "ESP32 DevKit V1 (30-pin)", "esp32", "esp32",
                 {"flash_mb": 4, "wifi": True, "bluetooth": True, "builtin_led": "D2", "usb_out_pins": ["VIN"]},
                 mount={"header": "esp32_devkit_30", "pinMap": {"VIN": "5V", "GND_2": "GND_1"}})


# --------------------------------------------------------------------------- ESP8266 dev board

def build_esp8266_dev(part_id="esp8266_nodemcu", tex_dir=None):
    L, W = 48.0, 26.0
    b = Board(part_id, L, W, "M_PCB_Black", "ESP8266 DEV BOARD", tex_dir)
    left = ["A0", "RSV", "RSV", "SD3", "SD2", "SD1", "CMD", "SD0", "CLK", "GND", "3V3", "EN", "RST", "GND", "VIN"]
    right = ["D0", "D1", "D2", "D3", "D4", "3V3", "GND", "D5", "D6", "D7", "D8", "RX", "TX", "GND", "3V3"]
    x0 = L / 2 - 6.0
    b.row(left, 11.43, x0)
    b.row(right, -11.43, x0)
    for (x, y) in ((-L / 2 + 2.0, 9.0), (-L / 2 + 2.0, -9.0), (L / 2 - 2.0, 9.0), (L / 2 - 2.0, -9.0)):
        b.silk.hole(x, y, 1.1)
    b.silk.text(-7.0, 0.0, "ESP8266 DEV BOARD", 1.4)
    b.silk.text(-L / 2 + 6.5, 6.0, "RST", 0.9)
    b.silk.text(-L / 2 + 6.5, -6.0, "FLASH", 0.9)
    b.top = b.finish_silk()
    b.headers()
    b.rf_module(L / 2 - 11.0, 0, 16.0, 24.0, 15.0, ["WIFI", "MODULE"])
    b.usb("micro", -L / 2, 0)
    b.button("rst", -L / 2 + 6.5, 8.5, (3.0, 4.0))
    b.button("flash", -L / 2 + 6.5, -8.5, (3.0, 4.0))
    chip(b.mb, -9.0, 0.0, b.top, 5.0, 4.0, 1.4, 4)
    chip(b.mb, -2.0, -5.0, b.top, 3.0, 3.0, 1.0, 2)
    passives(b.mb, [(-2.0, 5.0), (-4.0, 7.5), (-14.0, 5.0)], b.top)
    b.led("gpio2", L / 2 - 4.0, -6.5, "#2a7aff")
    return _done(b, "ESP8266 dev board (NodeMCU v2 style)", "esp8266", "esp8266",
                 {"flash_mb": 4, "wifi": True, "builtin_led": "D4", "usb_out_pins": ["VIN"]},
                 mount={"header": "nodemcu_30",
                        "pinMap": {"VIN": "5V", "3V3_1": "3V3", "3V3_2": "3V3", "3V3_3": "3V3",
                                   "GND_2": "GND_1", "GND_3": "GND_1", "GND_4": "GND_1"}})


# --------------------------------------------------------------------------- ESP-01

def build_esp01(part_id="esp01", tex_dir=None):
    L, W = 24.7, 14.3
    b = Board(part_id, L, W, "M_PCB_Black", "ESP-01", tex_dir, px=512)
    # 2 x 4 header at the -X end; seen from the top with the antenna at +X
    hx = -L / 2 + 2.2
    rows = [["GND", "IO2", "IO0", "RX"], ["TX", "EN", "RST", "3V3"]]
    for r, labels in enumerate(rows):
        x = hx + r * PITCH
        ys = [(1.5 - i) * PITCH for i in range(4)]
        ids = [safe_id(lb) for lb in labels]
        b.rows.append([ids, labels, [x] * 4, None])
        b.rows[-1][3] = ys  # per-pin y
        for lb, y in zip(labels, ys):
            b.silk.pad(x, y, 0.8)
            b.silk.text(x + (-2.4 if r == 0 else 2.4) + (0 if r == 0 else 2.2), y, lb, 0.7)
    b.antenna_silk(L / 2 - 4.0, 0, 6.0, W - 3.0)
    b.top = b.finish_silk()
    mb = b.mb
    for ids, labels, xs, ys in b.rows:
        mb.box_z0(xs[0], 0, 0, PITCH, 4 * PITCH, SPACER, "M_Plastic_Black")
        for x, y in zip(xs, ys):
            mb.box_z0(x, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + SPACER + T + 1.0, "M_Metal_Gold")
    chip(mb, 1.5, 1.0, b.top, 5.0, 5.0, 0.9, 4)      # Wi-Fi SoC (QFN look)
    chip(mb, 1.0, -4.5, b.top, 4.9, 3.9, 1.4, 4)     # flash
    mb.box_z0(6.0, 3.8, b.top, 3.2, 2.5, 0.8, "M_Metal_Steel")  # crystal
    b.led("power", 6.5, -1.5, "#ff3020")
    b.led("tx", 6.5, -3.0, "#2a7aff")
    # custom pin creation (2 rows with per-pin y)
    b.mb.build(b.col, b.root)
    meta = []
    all_ids = [i for r in b.rows for i in r[0]]
    for (ids, labels, xs, ys) in b.rows:
        pins(b.col, b.root, ids, [(x, y, -LEG_BELOW) for x, y in zip(xs, ys)])
        meta += [b.pin_meta(i, lb) for i, lb in zip(ids, labels)]
    assert len(set(all_ids)) == len(all_ids)
    return b.root, dict(category="boards", name="ESP-01 (ESP8266)", budget="small_board", pins=meta,
                        fidelity="cycle-accurate", properties={"mcu": "esp8266", "family": "esp8266", "logic_v": 3.3,
                                                               "flash_mb": 1, "wifi": True})


# --------------------------------------------------------------------------- RP2040 Pico / Pico W

PICO_LEFT = ["GP0", "GP1", "GND", "GP2", "GP3", "GP4", "GP5", "GND", "GP6", "GP7", "GP8", "GP9", "GND", "GP10",
             "GP11", "GP12", "GP13", "GND", "GP14", "GP15"]
PICO_RIGHT = ["VBUS", "VSYS", "GND", "3V3_EN", "3V3", "ADC_VREF", "GP28", "AGND", "GP27", "GP26", "RUN", "GP22",
              "GND", "GP21", "GP20", "GP19", "GP18", "GND", "GP17", "GP16"]


def build_pico(part_id="pico", wireless=False, tex_dir=None):
    L, W = 51.0, 21.0
    b = Board(part_id, L, W, "M_PCB_Green", "RP2040", tex_dir)
    x0 = (19) / 2 * PITCH
    b.row(PICO_LEFT, 8.89, x0, label_size=0.8)
    b.row(PICO_RIGHT, -8.89, x0, label_size=0.8)
    for (x, y) in ((L / 2 - 2.0, 5.7), (L / 2 - 2.0, -5.7), (-L / 2 + 2.0, 5.7), (-L / 2 + 2.0, -5.7)):
        b.silk.hole(x, y, 1.05)
    b.silk.text(-4.0, 0.0, "RP2040 BOARD" + (" W" if wireless else ""), 1.3)
    b.silk.text(L / 2 - 9.0, -4.0, "BOOTSEL", 0.8)
    for i, lb in enumerate(("SWCLK", "GND", "SWDIO")):  # debug pads at the -X end
        b.silk.pad(-L / 2 + 1.6, (1 - i) * PITCH, 0.7)
    b.top = b.finish_silk()
    b.headers()
    b.usb("micro", L / 2, 0, toward=1)
    chip(b.mb, -1.0, 0.0, b.top, 7.0, 7.0, 0.9, 7)      # RP2040 (QFN look)
    chip(b.mb, 8.0, 3.0, b.top, 5.2, 5.0, 1.4, 4)       # QSPI flash
    b.mb.box_z0(6.5, -4.0, b.top, 3.2, 2.5, 0.8, "M_Metal_Steel")  # crystal
    passives(b.mb, [(4.0, 5.5), (4.0, -5.5), (-6.0, 5.5), (-6.0, -5.5), (12.0, -5.0)], b.top)
    b.button("bootsel", L / 2 - 9.0, -1.0, (4.0, 3.0))
    if wireless:  # wireless chip under a metal can + antenna at the -X end
        b.mb.box_z0(-12.0, 0, b.top, 10.0, 10.0, 1.4, "M_Metal_Tin")
        img = label_texture(f"{part_id}_can", 8.0, 8.0, ["WIFI"], tex_dir, bg="#c9ccce", fg="#4a4c4f", px=128)
        textured(f"M_{part_id}_Can", img, 0.4, 0.35)
        b.mb.decal((-12.0, 0, b.top + 1.41), (8.0, 8.0), f"M_{part_id}_Can", facing="+z")
        b.mb.box_z0(-L / 2 + 4.0, 0, b.top, 3.0, 12.0, 0.6, "M_Ceramic_Tan")  # antenna
        led_name = "led"
    else:
        led_name = "gp25"
    b.led(led_name, L / 2 - 4.0, 5.5, "#38e05a")
    name = "RP2040 Pico W compatible" if wireless else "RP2040 Pico compatible"
    return _done(b, name, "rp2040", "rp2040",
                 {"flash_mb": 2, "wifi": wireless, "bluetooth": wireless,
                  "builtin_led": "WL_GPIO0" if wireless else "GP25"})


# --------------------------------------------------------------------------- Nano

def build_nano(part_id="nano", tex_dir=None):
    L, W = 43.2, 18.5
    b = Board(part_id, L, W, "M_PCB_Blue", "NANO", tex_dir, voltage=5)
    left = ["D13", "3V3", "AREF", "A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "5V", "RESET", "GND", "VIN"]
    right = ["D12", "D11", "D10", "D9", "D8", "D7", "D6", "D5", "D4", "D3", "D2", "GND", "RESET", "D0", "D1"]
    x0 = L / 2 - 3.7
    b.row(left, 7.62, x0, label_size=0.75)
    b.row(right, -7.62, x0, label_size=0.75)
    b.silk.text(-2.0, 0.0, "NANO compatible", 1.3, rot=0)
    b.silk.text(-L / 2 + 3.0, 0, "ICSP", 0.8, rot=90)
    b.top = b.finish_silk()
    b.headers()
    b.usb("mini", L / 2, 0, toward=1)
    chip(b.mb, -5.0, 0.0, b.top, 7.0, 7.0, 1.0, 8)  # ATmega328P TQFP-32 look
    chip(b.mb, 7.0, 0.0, b.top, 4.0, 5.0, 1.4, 4)       # USB-serial
    b.mb.box_z0(1.0, 4.0, b.top, 3.2, 1.6, 1.0, "M_Metal_Steel")
    b.button("reset", 2.0, -3.5, (3.0, 3.0))
    passives(b.mb, [(-12.0, 3.0), (-12.0, -3.0), (12.0, 4.0), (12.0, -4.0)], b.top)
    for i, (n, lit) in enumerate((("tx", "#ffd21a"), ("rx", "#ffd21a"), ("power", "#38e05a"), ("l13", "#ffb21a"))):
        b.led(n, 12.5 - 0.0, -2.0 + i * 1.3 - 0.6, lit)
    return _done(b, "Nano compatible (ATmega328P)", "avr", "atmega328p", {"clock_hz": 16000000, "builtin_led": "D13"})


# --------------------------------------------------------------------------- Pro Mini

def build_pro_mini(part_id="pro_mini", tex_dir=None):
    L, W = 33.0, 18.0
    b = Board(part_id, L, W, "M_PCB_Blue", "PRO MINI", tex_dir, voltage=5, px=1024)
    left = ["RAW", "GND", "RST", "VCC", "A3", "A2", "A1", "A0", "D13", "D12", "D11", "D10"]
    right = ["D1", "D0", "RST", "GND", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9"]
    x0 = L / 2 - 3.0
    b.row(left, 7.62, x0, label_size=0.7)
    b.row(right, -7.62, x0, label_size=0.7)
    b.silk.text(-1.0, -2.5, "PRO MINI", 1.2)
    b.silk.text(-1.0, -4.2, "compatible 5V", 0.8)
    ftdi = ["GND", "CTS", "VCC", "RXI", "TXO", "DTR"]
    for i, lb in enumerate(ftdi):
        y = (2.5 - i) * PITCH
        b.silk.pad(L / 2 - 1.3, y, 0.7)
    b.top = b.finish_silk()
    b.headers()
    # right-angle FTDI header at the +X end, pins pointing +X
    mb = b.mb
    mb.box_z0(L / 2 - 1.3, 0, b.top, PITCH, 6 * PITCH, 2.5, "M_Plastic_Black")
    for i, lb in enumerate(ftdi):
        y = (2.5 - i) * PITCH
        mb.box_z0(L / 2 - 1.3, y, b.top - 1.0, 0.64, 0.64, 2.5, "M_Metal_Gold")
        mb.box((L / 2 + 2.7, y, b.top + 1.25), (8.0, 0.64, 0.64), "M_Metal_Gold")
        b.side.append((f"FTDI_{lb}", f"FTDI {lb}", (L / 2 + 6.7, y, b.top + 1.25), "+x"))
    chip(mb, -3.0, 2.0, b.top, 7.0, 7.0, 1.0, 8)
    mb.box_z0(5.0, 2.0, b.top, 3.2, 1.6, 0.9, "M_Ceramic_Tan")  # resonator
    chip(mb, 6.0, -3.0, b.top, 3.0, 3.0, 1.0, 2)                 # regulator
    b.button("reset", -10.0, -2.0, (3.0, 3.0))
    b.led("power", 9.5, 4.0, "#38e05a")
    b.led("l13", -10.5, 3.5, "#ff3020")
    return _done(b, "Pro Mini compatible 5 V (ATmega328P)", "avr", "atmega328p",
                 {"clock_hz": 16000000, "builtin_led": "D13"})


_ = math
