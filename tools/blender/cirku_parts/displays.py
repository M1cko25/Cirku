"""Wave 2 displays and lights: 0.96" I2C OLED (SSD1306 128x64) and WS2812B NeoPixels
(single breakout, 8-pixel stick, 16-pixel ring, 8-pixel strip segment).

OLED: the `screen` mesh covers the active area with UVs 0..1; the app draws the framebuffer into it.
NeoPixels: one `light_px<i>` mesh per pixel with its own `M_Emit_px<i>` (channel rgb); pixel order
follows the data chain (px0 is the first pixel after DIN).
"""
import math

from .common import PITCH, MeshBuilder, make_pin, make_root, part_collection
from .materials import emit_material
from .module import LEG_BELOW, SPACER, T, Silk, header_down, header_xs, passives, pcb, pins, side_pin


def build_oled(part_id="oled_096_i2c", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="display")
    w, d = 27.3, 27.8
    ids = ["GND", "VCC", "SCL", "SDA"]
    xs = header_xs(4)
    hy = d / 2 - 1.6
    silk = Silk(w, d, "M_PCB_Blue")
    for (x, y) in ((-w / 2 + 2.0, d / 2 - 2.0), (w / 2 - 2.0, d / 2 - 2.0), (-w / 2 + 2.0, -d / 2 + 2.0), (w / 2 - 2.0, -d / 2 + 2.0)):
        silk.hole(x, y, 1.0)
    for pid, x in zip(ids, xs):
        silk.text(x, hy - 2.4, pid, 0.9)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down(mb, xs, hy)
    gy = -2.0
    mb.box_z0(0, gy, top, 26.7, 19.3, 1.2, "M_Glass")
    mb.box_z0(0, gy, top, 26.0, 18.6, 1.1, "M_Chip")  # panel behind the glass
    mb.box_z0(0, gy - 10.0, top - 0.2, 12.0, 2.0, 0.3, "M_Ceramic_Tan")  # flex tail
    passives(mb, [(-9.0, hy - 4.6), (9.0, hy - 4.6)], top)
    mb.build(col, root)
    scr = MeshBuilder("screen")
    scr.decal((0, gy + 1.0, top + 1.22), (21.74, 10.86), "M_Screen", facing="+z")
    scr.build(col, root, resolution="128x64", kind="oled", controller="ssd1306")
    pins(col, root, ids, contacts)
    meta = [{"id": "GND", "label": "GND", "type": "gnd", "voltage": 0}, {"id": "VCC", "label": "VCC", "type": "power", "voltage": 5},
            {"id": "SCL", "label": "SCL", "type": "i2c", "voltage": 5}, {"id": "SDA", "label": "SDA", "type": "i2c", "voltage": 5}]
    return root, dict(category="displays", name="OLED 0.96\" 128x64 I2C (SSD1306)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"i2c_address": "0x3C", "width": 128, "height": 64})


# --------------------------------------------------------------------------- NeoPixels

def _pixel(col, root, mb, i, x, y, z, rot=0.0):
    """5050 package body in `mb`; its glowing window is its own light_ mesh."""
    mb.box_z0(x, y, z, 5.0, 5.0, 1.5, "M_LED_Pixel", )
    emit_material(f"px{i}", "#ffffff")
    m = MeshBuilder(f"light_px{i}")
    m.cylinder((x, y, z + 1.52), 1.9, 0.04, f"M_Emit_px{i}", segments=16, smooth=False)
    m.build(col, root, channel="rgb", index=i)


def _pixel_meta(ids):
    t = {"DIN": ("digital", 5), "DOUT": ("digital", 5), "VCC": ("power", 5), "GND": ("gnd", 0)}
    return [{"id": pid, "label": {"VCC": "5V"}.get(pid, pid), "type": t[pid][0], "voltage": t[pid][1]} for pid in ids]


def build_neopixel_single(part_id="neopixel_single", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="light")
    w = 12.0
    ids = ["DIN", "VCC", "GND", "DOUT"]
    xs = header_xs(4)
    silk = Silk(w, w, "M_PCB_Black")
    for pid, x in zip(ids, xs):
        silk.text(x, -w / 2 + 3.4, {"VCC": "5V", "DOUT": "DO", "DIN": "DI"}.get(pid, pid), 0.7)
    top = pcb(col, root, part_id, w, w, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down(mb, xs, -w / 2 + 1.4)
    passives(mb, [(4.0, 3.5)], top)
    _pixel(col, root, mb, 0, 0, 1.5, top)
    mb.build(col, root)
    pins(col, root, ids, contacts)
    return root, dict(category="lights", name="NeoPixel WS2812B single", budget="module", pins=_pixel_meta(ids),
                      fidelity="behavioural", properties={"pixels": 1, "order": "GRB"})


def build_neopixel_stick(part_id="neopixel_stick_8", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="light")
    n, pitch = 8, 6.3
    L, w = n * pitch + 6.0, 10.2
    ids = ["GND", "DIN", "VCC", "GND2"]
    ys = header_xs(4)
    hx = -L / 2 + 1.6
    silk = Silk(L, w, "M_PCB_Black")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.3, y, {"GND2": "G", "GND": "G", "VCC": "5V", "DIN": "DI"}[pid], 0.7, align="LEFT")
    top = pcb(col, root, part_id, L, w, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = []
    for y in ys:
        mb.box_z0(hx, y, 0, PITCH, PITCH, SPACER, "M_Plastic_Black")
        mb.box_z0(hx, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + SPACER + T + 1.0, "M_Metal_Gold")
        contacts.append((hx, y, -LEG_BELOW))
    x0 = -L / 2 + 6.0 + pitch / 2
    for i in range(n):
        _pixel(col, root, mb, i, x0 + i * pitch, 0.6, top)
    mb.build(col, root)
    pins(col, root, ids, contacts)
    meta = _pixel_meta(["GND", "DIN", "VCC"]) + [{"id": "GND2", "label": "GND", "type": "gnd", "voltage": 0}]
    return root, dict(category="lights", name="NeoPixel stick 8 x WS2812B", budget="module", pins=meta,
                      fidelity="behavioural", properties={"pixels": n, "order": "GRB"})


def _annulus(mb, r_in, r_out, z0, t, mat, seg=48):
    bm = mb.bm
    idx = mb._slot(mat)
    rings = []
    for r, z in ((r_out, z0), (r_out, z0 + t), (r_in, z0 + t), (r_in, z0)):
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * k / seg) * 0.001, r * math.sin(2 * math.pi * k / seg) * 0.001,
                                    z * 0.001)) for k in range(seg)])
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for k in range(seg):
            k2 = (k + 1) % seg
            f = bm.faces.new((a[k], a[k2], b[k2], b[k]))
            f.material_index = idx
    new = [f for f in bm.faces if f.material_index == idx]
    import bmesh as _bm
    _bm.ops.recalc_face_normals(bm, faces=new)


def build_neopixel_ring(part_id="neopixel_ring_16", tex_dir=None):
    """Lies flat; origin = underside centre. Solder pads on the back, pins point -Z."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="light")
    n, r_in, r_out = 16, 15.9, 22.25
    mb = MeshBuilder("ring")
    _annulus(mb, r_in, r_out, 0.0, T, "M_PCB_Black", seg=64)
    rm = (r_in + r_out) / 2
    for i in range(n):  # pixel 0 at 12 o'clock, clockwise seen from the top
        a = math.radians(90 - i * 360 / n)
        _pixel(col, root, mb, i, rm * math.cos(a), rm * math.sin(a), T)
    ids = ["VCC", "DIN", "DOUT", "GND"]
    pads = []
    for j, pid in enumerate(ids):  # four pads on the back near 6 o'clock
        a = math.radians(-90 + (j - 1.5) * 12)
        x, y = rm * math.cos(a), rm * math.sin(a)
        mb.box_z0(x, y, -0.05, 2.2, 2.2, 0.05, "M_Metal_Gold")
        pads.append((x, y, -0.05))
    mb.build(col, root)
    for pid, c in zip(ids, pads):
        make_pin(pid, root, col, c, direction="down")
    return root, dict(category="lights", name="NeoPixel ring 16 x WS2812B", budget="module", pins=_pixel_meta(ids),
                      fidelity="behavioural", properties={"pixels": n, "order": "GRB"})


def build_neopixel_strip(part_id="neopixel_strip_8", tex_dir=None):
    """Flexible strip segment, 60 LEDs/m (16.67 mm pitch); pads at the -X end, wires leave along -X."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="light")
    n, pitch, w = 8, 1000.0 / 60, 10.0
    L = n * pitch
    mb = MeshBuilder("strip")
    mb.box_z0(0, 0, 0, L, w, 0.3, "M_Plastic_White")
    for i in range(n):
        x = -L / 2 + pitch / 2 + i * pitch
        _pixel(col, root, mb, i, x, 0.5, 0.3)
        mb.box_z0(x + pitch / 2 - 2.6, -2.8, 0.3, 1.6, 0.8, 0.45, "M_Ceramic_Tan")
    ids = ["VCC", "DIN", "GND"]
    contacts = []
    for pid, y in zip(ids, (3.0, 0.0, -3.0)):
        for x in (-L / 2 + 1.2, L / 2 - 1.2):
            mb.box_z0(x, y, 0.3, 2.0, 2.0, 0.05, "M_Metal_Gold")
        contacts.append((-L / 2, y, 0.35))
    mb.build(col, root)
    for pid, c in zip(ids, contacts):
        side_pin(col, root, pid, c, "-x")
    return root, dict(category="lights", name="NeoPixel strip 8 x WS2812B (60/m)", budget="module",
                      pins=_pixel_meta(ids), fidelity="behavioural", properties={"pixels": n, "order": "GRB",
                                                                                 "pitch_mm": round(pitch, 3)})
