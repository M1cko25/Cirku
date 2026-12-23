"""Wave 4 sensors: RC522 RFID reader + card + key tag, IR obstacle module (FC-51 style),
IR receiver (VS1838B style), MQ-135 air quality module.

Card and tag have no pins: they are scene objects the reader senses (cirku_class "tag", uid property).
"""
import math

from .common import PITCH, MeshBuilder, make_empty, make_pin, make_root, part_collection
from .materials import textured
from .module import (LEG_BELOW, SPACER, T, Silk, chip, header_down_y, passives, pcb, pin_meta, pins, smd_led,
                     trimmer)
from .texture2d import Layout, label_texture


def _sense(col, root, name, loc, rot=(0, 0, 0), **props):
    return make_empty(f"sense_{name}", root, col, loc, rot, size=0.004, display="CONE", **props)


# --------------------------------------------------------------------------- RC522

def build_rc522(part_id="rfid_rc522", tex_dir=None):
    """RC522 13.56 MHz reader, 8-pin header down at the -X end, antenna loop printed on the silkscreen."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 60.0, 39.5
    ids = ["SDA", "SCK", "MOSI", "MISO", "IRQ", "GND", "RST", "VCC"]
    labels = {"VCC": "3.3V"}
    hx = -w / 2 + 2.0
    ys = [(3.5 - i) * PITCH for i in range(8)]
    silk = Silk(w, d, "M_PCB_Blue")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.2, y, labels.get(pid, pid), 0.9, align="LEFT")
    ax, aw, ad = 8.0, 40.0, 33.0  # antenna loop centre x, size
    for k in range(4):
        o = k * 1.3
        silk.box(ax, 0, aw - 2 * o, ad - 2 * o, color="#4fa3c0", lw=0.6)
    for (x, y) in ((w / 2 - 3.5, d / 2 - 3.5), (w / 2 - 3.5, -d / 2 + 3.5), (-w / 2 + 12.0, d / 2 - 3.5), (-w / 2 + 12.0, -d / 2 + 3.5)):
        silk.hole(x, y, 1.5)
    silk.text(ax, 0, "13.56MHz", 1.6, color="#9fd0e0")
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    cx = -w / 2 + 12.0
    chip(mb, cx, 0, top, 5.0, 5.0, 0.9, 4)  # MFRC522 (QFN-ish)
    mb.box_z0(cx, 9.0, top, 5.0, 3.2, 1.0, "M_Metal_Steel")  # 27.12 MHz crystal
    passives(mb, [(cx - 3.5, -6.0), (cx, -6.0), (cx + 3.5, -6.0), (cx + 4.0, 4.0), (cx - 4.0, 4.0),
                  (cx + 5.0, -10.0), (cx - 5.0, 10.0)], top)
    mb.box_z0(cx + 6.0, -2.0, top, 1.6, 3.2, 0.9, "M_Chip")  # inductors
    mb.box_z0(cx + 6.0, 2.0, top, 1.6, 3.2, 0.9, "M_Chip")
    mb.build(col, root)
    pins(col, root, ids, contacts)
    _sense(col, root, "rfid", (ax, 0, top), kind="rfid", fov_deg=120.0, range_m=0.05)
    meta = pin_meta([("SDA", "spi", 3.3, "SDA (SS)"), ("SCK", "spi", 3.3), ("MOSI", "spi", 3.3), ("MISO", "spi", 3.3),
                     ("IRQ", "digital", 3.3), ("GND", "gnd", 0), ("RST", "digital", 3.3), ("VCC", "power", 3.3, "3.3V")])
    for m in meta:
        if m["type"] in ("spi", "digital"):
            m["input_max_v"] = 5.5  # works on 5 V boards in practice: warn, don't block Run
    return root, dict(category="sensors", name="RFID reader RC522 (13.56 MHz)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"protocol": "ISO14443A", "interface": "spi", "range_mm": 50})


def build_rfid_card(part_id="rfid_card", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="tag")
    w, d, t = 85.6, 54.0, 0.8
    img = label_texture(f"{part_id}_face", w, d, ["RFID", "13.56 MHz"], tex_dir, bg="#f4f4f0", fg="#9aa0a6", px=256)
    textured(f"M_{part_id}_Face", img, 0.0, 0.4)
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, w, d, t, "M_Plastic_White")
    mb.decal((0, 0, t + 0.005), (w, d), f"M_{part_id}_Face", facing="+z")
    mb.build(col, root)
    return root, dict(category="sensors", name="RFID card (MIFARE Classic 1K compatible)", budget="passive", pins=[],
                      fidelity="behavioural", properties={"uid": "DE AD BE EF", "type": "mifare_1k"})


def build_rfid_tag(part_id="rfid_tag", tex_dir=None):
    """Key-fob tag: rounded body with a key-ring tab."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="tag")
    t = 5.0
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, t / 2), 15.0, t, "M_Plastic_Blue", segments=32)
    mb.box_z0(0, 14.0, 0, 16.0, 14.0, t, "M_Plastic_Blue")
    mb.cylinder((0, 20.5, t + 0.01), 3.0, 0.05, "M_Hole", segments=16, smooth=False)  # ring hole
    mb.cylinder((0, 20.5, -0.01), 3.0, 0.05, "M_Hole", segments=16, smooth=False)
    mb.build(col, root)
    return root, dict(category="sensors", name="RFID key tag", budget="passive", pins=[], fidelity="behavioural",
                      properties={"uid": "12 34 56 78", "type": "mifare_1k"})


# --------------------------------------------------------------------------- IR obstacle

def build_ir_obstacle(part_id="ir_obstacle", tex_dir=None):
    """FC-51 style: IR LED + photodiode at the +X end looking +X, LM393, trimmer, 3 pins at the -X end."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 31.0, 14.5
    ids = ["OUT", "GND", "VCC"]
    hx = -w / 2 + 1.6
    ys = [PITCH, 0.0, -PITCH]
    silk = Silk(w, d, "M_PCB_Blue")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.0, y, pid, 0.8, align="LEFT")
    silk.hole(1.5, 0, 1.5)
    silk.text(-4.5, d / 2 - 1.2, "PWR", 0.7)
    silk.text(-4.5, -d / 2 + 1.2, "OBS", 0.7)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    chip(mb, -6.5, 0.6, top, 4.0, 3.0, 1.3, 4, rot90=True)
    passives(mb, [(-3.0, 4.5), (-3.0, -4.5), (5.5, 5.0)], top)
    trimmer(col, root, mb, "sensitivity", 7.5, -2.5, top, size=5.0)
    # emitters bent forward, lenses looking +X
    ez = top + 2.8
    for y, mat in ((2.9, "M_LED_Clear"), (-2.9, "M_Plastic_Black")):
        mb.cylinder((w / 2 + 2.0, y, ez), 2.5, 5.0, mat, segments=16, rot_deg=(0, 90, 0))
        mb.cylinder((w / 2 + 4.9, y, ez), 2.5, 0.8, mat, segments=16, rot_deg=(0, 90, 0), radius2=1.6)
        for s in (-1, 1):
            mb.box((w / 2 - 1.5, y + s * 1.27, top + 1.4), (3.0, 0.4, 0.4), "M_Metal_Tin")
    mb.build(col, root)
    smd_led(col, root, "power", -4.5, d / 2 - 2.6, top, "#ff3020")
    smd_led(col, root, "obstacle", -4.5, -d / 2 + 2.6, top, "#38e05a")
    pins(col, root, ids, contacts)
    _sense(col, root, "ir", (w / 2 + 5.3, 0, ez), (0, 90, 0), kind="ir_reflect", fov_deg=35.0, range_m=0.3)
    meta = pin_meta([("OUT", "digital", 5), ("GND", "gnd", 0), ("VCC", "power", 5)])
    return root, dict(category="sensors", name="IR obstacle sensor module", budget="module", pins=meta,
                      fidelity="behavioural", properties={"active": "low", "range_min_m": 0.02, "range_m": 0.3})


# --------------------------------------------------------------------------- IR receiver

def build_ir_receiver(part_id="ir_receiver_vs1838b", tex_dir=None):
    """3-leg 38 kHz IR receiver, dome facing -Y. Pin order OUT, GND, VCC (left to right seen from the dome)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    z0, h = 2.5, 7.0
    body = MeshBuilder("body")
    body.box_z0(0, 0.5, z0, 6.0, 3.6, h, "M_Plastic_Black")
    body.cylinder((0, -1.3, z0 + h / 2 + 0.3), 1.9, 1.2, "M_Plastic_Black", segments=16, rot_deg=(90, 0, 0))
    body.build(col, root)
    legs = MeshBuilder("legs")
    xs = [-PITCH, 0.0, PITCH]
    for x in xs:
        legs.box_z0(x, 0.5, -LEG_BELOW, 0.5, 0.4, LEG_BELOW + z0 + 0.2, "M_Metal_Tin")
    legs.build(col, root)
    ids = ["OUT", "GND", "VCC"]
    for pid, x in zip(ids, xs):
        make_pin(pid, root, col, (x, 0.5, -LEG_BELOW), direction="down")
    _sense(col, root, "ir", (0, -1.9, z0 + h / 2 + 0.3), (90, 0, 0), kind="ir_rx", fov_deg=90.0, range_m=8.0)
    meta = pin_meta([("OUT", "digital", 5), ("GND", "gnd", 0), ("VCC", "power", 5)])
    return root, dict(category="sensors", name="IR receiver 38 kHz (VS1838B style)", budget="passive", pins=meta,
                      fidelity="behavioural", properties={"carrier_hz": 38000, "active": "low", "protocols": ["NEC"]})


# --------------------------------------------------------------------------- MQ-135

def build_mq135(part_id="mq135", tex_dir=None):
    return _build_mq(part_id, tex_dir, dict(
        name="Air quality sensor MQ-135", gas="co2_equiv",
        properties={"heater_v": 5, "rl_ohm": 10000, "r0_ohm": 76000, "threshold_ppm": 1000,
                    "curve": {"a": 116.6, "b": -2.77}}))


def build_mq2(part_id="mq2", tex_dir=None):
    return _build_mq(part_id, tex_dir, dict(
        name="Smoke sensor MQ-2", gas="smoke", label="MQ-2",
        properties={"heater_v": 5, "rl_ohm": 5000, "r0_ohm": 10000, "threshold_ppm": 1000,
                    "curve": {"a": 3200, "b": -2.27}}))


def _build_mq(part_id, tex_dir, spec):
    """MQ gas sensor module: steel-mesh sensor can on top, comparator parts, AO/DO, 4 pins at the -X end."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 32.0, 22.0
    ids = ["VCC", "GND", "DO", "AO"]
    hx = -w / 2 + 1.8
    ys = [(1.5 - i) * PITCH for i in range(4)]
    silk = Silk(w, d, "M_PCB_Blue")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.1, y, pid, 0.85, align="LEFT")
    silk.hole(w / 2 - 2.5, d / 2 - 2.5, 1.4)
    silk.hole(w / 2 - 2.5, -d / 2 + 2.5, 1.4)
    silk.text(-6.5, d / 2 - 1.3, "PWR", 0.7)
    silk.text(-6.5, -d / 2 + 1.3, "DO", 0.7)
    if spec.get("label"):
        silk.text(4.0, d / 2 - 0.9, spec["label"], 0.9)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    lay = Layout((-6.6, -6.6, 6.6, 6.6), background="#a7abb0")  # fits inside the r 9.5 can top
    for i in range(-5, 6):
        for j in range(-5, 6):
            if i * i + j * j <= 25:
                lay.disc(i * 1.2, j * 1.2, 0.38, "#202224")
    img = lay.render(f"{tex_dir}/{part_id}_mesh.png", 256)
    textured(f"M_{part_id}_Mesh", img, 0.4, 0.35)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    sx = 4.0
    mb.cylinder((sx, 0, top + 1.5), 9.75, 3.0, "M_Plastic_Black", segments=32)  # bakelite base
    mb.cylinder((sx, 0, top + 3.0 + 4.5), 9.5, 9.0, "M_Metal_Steel", segments=32)  # mesh can
    mb.decal((sx, 0, top + 12.01), (13.2, 13.2), f"M_{part_id}_Mesh", facing="+z")
    passives(mb, [(-6.5, 3.0), (-6.5, -3.0)], top)
    mb.build(col, root)
    smd_led(col, root, "power", -6.5, d / 2 - 2.8, top, "#ff3020")
    smd_led(col, root, "do", -6.5, -d / 2 + 2.8, top, "#38e05a")
    pins(col, root, ids, contacts)
    _sense(col, root, "gas", (sx, 0, top + 12.0), kind="gas", fov_deg=180.0, range_m=0.0, gas=spec["gas"])
    meta = pin_meta([("VCC", "power", 5), ("GND", "gnd", 0), ("DO", "digital", 5), ("AO", "analog", 5)])
    return root, dict(category="sensors", name=spec["name"], budget="module", pins=meta,
                      fidelity="behavioural", properties=spec["properties"])


# --------------------------------------------------------------------------- Flame sensor

def build_flame(part_id="flame_sensor", tex_dir=None):
    """KY-026 style: black IR photodiode at the +X end looking +X, LM393, trimmer, 4 pins at the -X end."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 34.0, 15.0
    ids = ["AO", "GND", "VCC", "DO"]
    hx = -w / 2 + 1.6
    ys = [(1.5 - i) * PITCH for i in range(4)]
    silk = Silk(w, d, "M_PCB_Red")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.0, y, pid, 0.8, align="LEFT")
    silk.hole(11.0, 0, 1.5)
    silk.text(-5.0, d / 2 - 1.1, "PWR", 0.7)
    silk.text(-5.0, -d / 2 + 1.1, "FLAME", 0.7)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    chip(mb, -6.0, 0.4, top, 4.0, 3.0, 1.3, 4, rot90=True)
    passives(mb, [(-1.6, 5.0), (-1.6, -5.0), (7.0, 5.0)], top)
    trimmer(col, root, mb, "sensitivity", 3.5, 0.0, top, size=6.5)
    ez = top + 2.8
    mb.cylinder((w / 2 + 2.0, 0, ez), 2.5, 5.0, "M_Plastic_Black", segments=16, rot_deg=(0, 90, 0))
    mb.cylinder((w / 2 + 4.9, 0, ez), 2.5, 0.8, "M_Plastic_Black", segments=16, rot_deg=(0, 90, 0), radius2=1.6)
    for s in (-1, 1):
        mb.box((w / 2 - 1.5, s * 1.27, top + 1.4), (3.0, 0.4, 0.4), "M_Metal_Tin")
    mb.build(col, root)
    smd_led(col, root, "power", -5.0, d / 2 - 2.6, top, "#ff3020")
    smd_led(col, root, "do", -5.0, -d / 2 + 2.6, top, "#38e05a")
    pins(col, root, ids, contacts)
    _sense(col, root, "flame", (w / 2 + 5.3, 0, ez), (0, 90, 0), kind="flame", fov_deg=60.0, range_m=1.0)
    meta = pin_meta([("AO", "analog", 5), ("GND", "gnd", 0), ("VCC", "power", 5), ("DO", "digital", 5)])
    return root, dict(category="sensors", name="Flame sensor module KY-026", budget="module", pins=meta,
                      fidelity="behavioural", properties={"fov_deg": 60, "threshold": 0.3})


_ = (math, SPACER, T)
