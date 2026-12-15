"""Wave 5 Linux boards: 85 x 56 mm single-board computers in the Raspberry Pi 4 B and Pi 5 layouts.

Not breadboard parts: the board sits on a table (PCB underside 2.5 mm up, resting on its under-side parts).
The 40-pin GPIO header is male, pins up: contacts at the pin tips, wires leave +Z.
Origin = board centre; +X = the USB / Ethernet edge, -Y = the power / HDMI edge, header along +Y.
Pin 1 (3V3) is on the inner row at the -X end; even pins are on the board edge row.
No logos or wordmarks (ADR-004): silkscreen reads "LINUX SBC 4" / "LINUX SBC 5".
"""
from ..common import PITCH, MeshBuilder
from ..materials import textured
from ..module import SPACER, T, chip, side_pin
from ..texture2d import label_texture
from .devboards import Board, uniq

# physical pin -> name (identical on Pi 4 and Pi 5)
GPIO40 = {
    1: "3V3", 2: "5V", 3: "GPIO2", 4: "5V", 5: "GPIO3", 6: "GND", 7: "GPIO4", 8: "GPIO14", 9: "GND", 10: "GPIO15",
    11: "GPIO17", 12: "GPIO18", 13: "GPIO27", 14: "GND", 15: "GPIO22", 16: "GPIO23", 17: "3V3", 18: "GPIO24",
    19: "GPIO10", 20: "GND", 21: "GPIO9", 22: "GPIO25", 23: "GPIO11", 24: "GPIO8", 25: "GND", 26: "GPIO7",
    27: "GPIO0", 28: "GPIO1", 29: "GPIO5", 30: "GND", 31: "GPIO6", 32: "GPIO12", 33: "GPIO13", 34: "GND",
    35: "GPIO19", 36: "GPIO16", 37: "GPIO26", 38: "GPIO20", 39: "GND", 40: "GPIO21",
}
ALT = {"GPIO2": ("i2c", "SDA1"), "GPIO3": ("i2c", "SCL1"), "GPIO14": ("uart", "TXD"), "GPIO15": ("uart", "RXD"),
       "GPIO10": ("spi", "MOSI"), "GPIO9": ("spi", "MISO"), "GPIO11": ("spi", "SCLK"), "GPIO8": ("spi", "CE0"),
       "GPIO7": ("spi", "CE1"), "GPIO0": ("i2c", "ID_SD"), "GPIO1": ("i2c", "ID_SC"), "GPIO18": ("pwm", "PWM0"),
       "GPIO12": ("pwm", "PWM0"), "GPIO13": ("pwm", "PWM1"), "GPIO19": ("pwm", "PWM1")}

L, W = 85.0, 56.0
X0, Y0 = -L / 2, -W / 2  # bottom-left corner; datasheet coordinates are measured from here


def P(x, y):
    """Datasheet mm from the bottom-left corner -> board-centred mm."""
    return X0 + x, Y0 + y


def _gpio_header(b):
    """2 x 20 male header, pins up. Returns (ids in physical order, contacts, meta)."""
    mb, top = b.mb, b.top
    hx0, _ = P(32.5 - 9.5 * PITCH, 0)
    _, y_in = P(0, 52.5 - PITCH / 2)
    _, y_out = P(0, 52.5 + PITCH / 2)
    mb.box_z0(hx0 + 9.5 * PITCH, (y_in + y_out) / 2, top, 20 * PITCH, 2 * PITCH, 2.5, "M_Plastic_Black")
    contacts, names = [], []
    for n in range(1, 41):
        col_i = (n - 1) // 2
        x = hx0 + col_i * PITCH
        y = y_in if n % 2 == 1 else y_out
        mb.box_z0(x, y, top - T - 1.0, 0.64, 0.64, T + 1.0 + 2.5 + 6.0, "M_Metal_Gold")
        contacts.append((x, y, top + 8.5))
        names.append(GPIO40[n])
        b.silk.pad(x, y, 0.9)
    ids = uniq(names)
    meta = []
    for n, (pid, name) in enumerate(zip(ids, names), start=1):
        if name == "GND":
            t, v, lb = "gnd", 0, "GND"
        elif name in ("3V3", "5V"):
            t, v, lb = "power", 3.3 if name == "3V3" else 5, name
        else:
            t, alt = ALT.get(name, ("digital", None))
            v = 3.3
            lb = f"{name} ({alt})" if alt else name
        meta.append({"id": pid, "label": lb, "type": t, "voltage": v, "physical": n})
    b.silk.text(hx0 - 2.2, y_in, "1", 1.0)
    b.silk.text(hx0 + 19 * PITCH + 2.4, y_out, "40", 1.0)
    return ids, contacts, meta


def _ethernet(mb, top, y):
    x, _ = P(L - 21.0 / 2 + 2.0, 0)
    mb.box_z0(x, y, top, 21.0, 16.0, 13.5, "M_Metal_Steel")
    mb.box((x + 10.51, y, top + 6.0), (0.05, 12.0, 9.0), "M_Hole")
    return (x + 10.5, y, top + 6.0)


def _usb_stack(mb, top, y, blue):
    x, _ = P(L - 17.5 / 2 + 2.0, 0)
    mb.box_z0(x, y, top, 17.5, 14.5, 16.0, "M_Metal_Steel")
    for k in (0, 1):
        z = top + 4.0 + k * 8.0
        mb.box((x + 8.76, y, z), (0.05, 12.0, 5.0), "M_Hole")
        mb.box((x + 8.0, y, z + 1.0), (1.5, 11.0, 1.6), "M_Plastic_Blue" if blue else "M_Plastic_Black")


def _bottom_edge(mb, top, audio):
    """USB-C power, 2 x micro HDMI (and the 3.5 mm jack on the Pi 4) on the -Y edge."""
    cx, cy = P(11.2, 3.5)
    mb.box_z0(cx, cy, top, 9.0, 7.5, 3.2, "M_Metal_Steel")
    mb.box((cx, Y0 - 0.26, top + 1.6), (7.0, 0.05, 2.2), "M_Hole")
    for hx in (26.0, 39.5):
        x, y = P(hx, 3.5)
        mb.box_z0(x, y, top, 6.5, 7.5, 3.0, "M_Metal_Steel")
        mb.box((x, Y0 - 0.26, top + 1.5), (5.5, 0.05, 1.8), "M_Hole")
    if audio:
        x, y = P(53.5, 7.0)
        mb.box_z0(x, y, top, 7.0, 14.0, 6.0, "M_Plastic_Black")
        mb.cylinder((x, Y0 - 0.5, top + 3.0), 3.0, 1.0, "M_Plastic_Black", segments=16, rot_deg=(90, 0, 0))
        mb.cylinder((x, Y0 - 1.01, top + 3.0), 1.8, 0.05, "M_Hole", segments=16, rot_deg=(90, 0, 0), smooth=False)
    return (cx, Y0 - 0.25, top + 1.6)


def _ffc(mb, top, x, y, length, along_x=True):
    """Flat-flex camera / display connector."""
    if along_x:
        mb.box_z0(x, y, top, length, 4.0, 5.5, "M_Plastic_White")
        mb.box_z0(x, y + 1.2, top + 5.5, length, 1.6, 0.6, "M_Plastic_Black")
    else:
        mb.box_z0(x, y, top, 4.0, length, 5.5, "M_Plastic_White")
        mb.box_z0(x + 1.2, y, top + 5.5, 1.6, length, 0.6, "M_Plastic_Black")


def _soc(b, x, y, size, label_lines):
    img = label_texture(f"{b.part_id}_soc", size - 2.0, size - 2.0, label_lines, b.tex_dir, bg="#b8bcc0", fg="#55585c", px=256)
    textured(f"M_{b.part_id}_SoC", img, 0.4, 0.35)
    b.mb.box_z0(x, y, b.top, size, size, 1.4, "M_Metal_Steel")
    b.mb.decal((x, y, b.top + 1.41), (size - 2.0, size - 2.0), f"M_{b.part_id}_SoC", facing="+z")


def _common(b):
    for (hx, hy) in ((3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5)):
        x, y = P(hx, hy)
        b.silk.hole(x, y, 1.35)


def _finish(b, name, props, side):
    ids, contacts, meta = _gpio_header(b)
    b.top = b.finish_silk()
    b.mb.build(b.col, b.root)
    from ..module import pins
    pins(b.col, b.root, ids, contacts, direction="up")
    for pid, label, t, v, loc, axis in side:
        side_pin(b.col, b.root, pid, loc, axis)
        meta.append({"id": pid, "label": label, "type": t, "voltage": v})
    props = dict(props, os="linux", gpio_header="40-pin", logic_v=3.3,
                 runtimes=["behavioural-python", "linux-vm"])
    return b.root, dict(category="boards", name=name, budget="large_board", pins=meta, fidelity="behavioural",
                        properties=props)


def build_pi4(part_id="pi4b", tex_dir=None):
    b = Board(part_id, L, W, "M_PCB_Green", "LINUX SBC 4", tex_dir, voltage=3.3, px=2048)
    b.top = SPACER + T
    _common(b)
    b.silk.text(*P(30.0, 18.0), "LINUX SBC 4", 2.4)
    b.silk.text(*P(30.0, 14.5), "40-PIN GPIO", 1.4)
    top = b.top
    mb = b.mb
    eth = _ethernet(mb, top, P(0, 10.25)[1])
    _usb_stack(mb, top, P(0, 29.0)[1], blue=True)   # USB 3
    _usb_stack(mb, top, P(0, 47.0)[1], blue=False)  # USB 2
    pwr = _bottom_edge(mb, top, audio=True)
    _soc(b, *P(29.0, 32.0), 15.0, ["QUAD A72", "1.8GHz"])
    chip(mb, *P(45.0, 32.0), top, 10.0, 14.0, 1.0, 6, rot90=False)         # RAM
    mb.box_z0(*P(9.0, 42.0), top, 12.0, 10.0, 1.6, "M_Metal_Tin")          # wireless can
    chip(mb, *P(63.0, 29.0), top, 6.0, 6.0, 0.9, 4)                        # USB controller
    _ffc(mb, top, *P(45.5, 11.5), 22.0, along_x=False)                      # camera
    _ffc(mb, top, *P(4.0, 28.0), 22.0, along_x=False)                       # display
    mb.box_z0(*P(51.0, 45.0), top, 5.0, 5.0, 3.0, "M_Plastic_Black")        # PoE header
    b.led("pwr", *P(1.5, 12.0), "#ff3020")
    b.led("act", *P(1.5, 9.0), "#38e05a")
    side = [("PWR_IN", "USB-C 5V in", "power", 5, pwr, "-y"), ("ETH", "Ethernet", "ethernet", 0, eth, "+x")]
    return _finish(b, "Single-board computer (Raspberry Pi 4 B compatible)",
                   {"soc": "BCM2711", "cpu": "4x Cortex-A72 1.8 GHz", "ram_gb": 4, "wifi": True, "bluetooth": True,
                    "usb3": 2, "usb2": 2}, side)


def build_pi5(part_id="pi5", tex_dir=None):
    b = Board(part_id, L, W, "M_PCB_Green", "LINUX SBC 5", tex_dir, voltage=3.3, px=2048)
    b.top = SPACER + T
    _common(b)
    b.silk.text(*P(30.0, 18.0), "LINUX SBC 5", 2.4)
    b.silk.text(*P(30.0, 14.5), "40-PIN GPIO", 1.4)
    top = b.top
    mb = b.mb
    eth = _ethernet(mb, top, P(0, 45.75)[1])          # Ethernet and USB swapped vs the Pi 4
    _usb_stack(mb, top, P(0, 9.0)[1], blue=False)    # USB 2
    _usb_stack(mb, top, P(0, 27.0)[1], blue=True)    # USB 3
    pwr = _bottom_edge(mb, top, audio=False)
    _soc(b, *P(29.0, 32.0), 17.0, ["QUAD A76", "2.4GHz"])
    chip(mb, *P(46.0, 32.0), top, 10.0, 14.0, 1.0, 6)                       # RAM
    chip(mb, *P(62.0, 30.0), top, 8.0, 8.0, 0.9, 5)                         # I/O controller (RP1 role)
    mb.box_z0(*P(9.0, 40.0), top, 12.0, 10.0, 1.6, "M_Metal_Tin")          # wireless can
    for mx in (48.0, 57.0):                                                 # two 4-lane MIPI connectors
        _ffc(mb, top, *P(mx, 9.0), 13.0, along_x=False)
    _ffc(mb, top, *P(2.5, 28.0), 16.0, along_x=False)                       # PCIe FFC on the -X edge
    mb.box_z0(*P(70.0, 52.5), top, 6.0, 3.0, 3.5, "M_Plastic_White")       # fan header
    mb.box_z0(*P(60.0, 45.0), top, 6.0, 3.0, 3.5, "M_Plastic_White")       # UART connector
    mb.box_z0(*P(20.0, 52.0), top, 3.0, 5.0, 3.0, "M_Plastic_Black")       # RTC battery header
    # power button on the -X edge
    bx, by = P(2.0, 9.0)
    mb.box_z0(bx, by, top, 3.0, 4.0, 1.6, "M_Metal_Steel")
    btn = MeshBuilder("ctrl_power")
    btn.box_z0(bx - 1.6, by, top + 0.3, 0.8, 2.2, 1.0, "M_Plastic_Black")
    btn.build(b.col, b.root, origin_mm=(bx - 1.6, by, top + 0.3), cirku_ctrl="press", axis="x", min=0.0, max=0.3)
    b.led("pwr", *P(1.5, 14.0), "#ff3020")
    b.led("act", *P(1.5, 16.5), "#38e05a")
    side = [("PWR_IN", "USB-C 5V in", "power", 5, pwr, "-y"), ("ETH", "Ethernet", "ethernet", 0, eth, "+x")]
    return _finish(b, "Single-board computer (Raspberry Pi 5 compatible)",
                   {"soc": "BCM2712", "cpu": "4x Cortex-A76 2.4 GHz", "ram_gb": 8, "wifi": True, "bluetooth": True,
                    "usb3": 2, "usb2": 2, "pcie": True}, side)
