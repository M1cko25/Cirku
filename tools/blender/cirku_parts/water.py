"""Water parts (Water Simulation v1, ADR-104): level strip, float switch, rain plate, 12 V valve,
flow sensor, turbidity probe and salinity (conductivity) probe.

Probes stand upright with their origin at the lowest point: the app compares that height with the
water level. Hose connections are `mount_in` / `mount_out` empties; the app keeps the same offsets
in packages/scene/src/waterVisuals.ts.
"""
import math

from .common import PITCH, MeshBuilder, make_empty, make_pin, make_root, part_collection
from .materials import textured
from .module import T, Silk, chip, header_down_y, passives, pcb, pin_meta, pins, side_pin, smd_led, trimmer
from .texture2d import Layout


def _top_header(mb, col, root, ids, y, z):
    """Row of male pins pointing up along X at height z (female jumpers go on them)."""
    for i, pid in enumerate(ids):
        x = (i - (len(ids) - 1) / 2) * PITCH
        mb.box_z0(x, y, z, PITCH, PITCH, 2.5, "M_Plastic_Black")
        mb.box_z0(x, y, z - 1.0, 0.64, 0.64, 9.5, "M_Metal_Gold")
        make_pin(pid, root, col, (x, y, z + 8.5), direction="up", pitch_mm=PITCH)


def _leads(mb, col, root, ids, mats, x0, z0, length, axis="-y"):
    n = len(ids)
    for i, (pid, mat) in enumerate(zip(ids, mats)):
        x = x0 + (i - (n - 1) / 2) * 1.8
        mb.cylinder((x, -length / 2, z0), 0.6, length, mat, segments=6, rot_deg=(90, 0, 0))
        mb.cylinder((x, -length - 2.0, z0), 0.3, 4.0, "M_Metal_Tin", segments=6, rot_deg=(90, 0, 0))
        side_pin(col, root, pid, (x, -length - 4.0, z0), axis)


def _hose_barb(mb, x, z, side):
    """Threaded end plus barb of an in-line part, pointing along +-X."""
    s = 1 if side > 0 else -1
    for i in range(5):
        mb.cylinder((x + s * (2.0 + i * 2.4), 0, z), 7.4, 1.5, "M_Plastic_White", segments=20, rot_deg=(0, 90, 0))
    mb.cylinder((x + s * 7.0, 0, z), 6.4, 14.0, "M_Plastic_White", segments=20, rot_deg=(0, 90, 0))
    mb.cylinder((x + s * 17.0, 0, z), 4.0, 8.0, "M_Plastic_White", segments=16, rot_deg=(0, 90, 0))
    mb.cylinder((x + s * 21.05, 0, z), 3.0, 0.1, "M_Hole", segments=16, rot_deg=(0, 90, 0), smooth=False)
    return x + s * 21.0


def build_level(part_id="water_level_sensor", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, h, strip = 20.0, 62.0, 40.0
    lay = Layout((0, 0, w, h), background="#a3231f")
    for i in range(10):
        lay.rect(1.9 + i * 1.8, 1.0 + strip / 2, 0.9, strip - 2.0, "#d9b35a" if i % 2 else "#d2d5d8")
    lay.text(w / 2, h - 14.0, "WATER", 2.4, "#f2f2ee")
    lay.text(w / 2, h - 18.0, "LEVEL", 2.0, "#f2f2ee")
    for i, t in enumerate(("S", "+", "-")):
        lay.text(w / 2 + (i - 1) * PITCH, h - 4.0, t, 1.8, "#f2f2ee")
    textured(f"M_{part_id}_Face", lay.render(f"{tex_dir}/{part_id}_face.png", 512), 0.0, 0.4)
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, w, T, h, "M_PCB_Red")
    mb.decal((0, -T / 2 - 0.02, h / 2), (w, h), f"M_{part_id}_Face", facing="-y")
    _top_header(mb, col, root, ["SIG", "VCC", "GND"], 0, h)
    mb.build(col, root)
    meta = pin_meta([("SIG", "analog", 5, "S"), ("VCC", "power", 5, "+"), ("GND", "gnd", 0, "-")])
    return root, dict(category="sensors", name="Water level sensor (strip)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"strip_m": 0.04})


def build_float(part_id="float_switch", tex_dir=None):
    """Origin = the switching level (middle of the float)."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, 8.0), 4.0, 52.0, "M_Plastic_White", segments=20)
    mb.cylinder((0, 0, -17.0), 5.6, 2.0, "M_Plastic_White", segments=20)
    mb.cylinder((0, 0, 14.0), 5.6, 2.0, "M_Plastic_White", segments=20)
    mb.cylinder((0, 0, 28.0), 8.5, 5.0, "M_Plastic_Grey", segments=6, smooth=False)
    _leads(mb, col, root, ["1", "2"], ["M_Wire_Red", "M_Wire_Black"], 0, 34.0, 30.0)
    mb.build(col, root)
    fl = MeshBuilder("anim_float")
    fl.cylinder((0, 0, 0), 11.0, 16.0, "M_Plastic_White", segments=28)
    fl.cylinder((0, 0, 0), 11.05, 3.0, "M_Plastic_Red", segments=28)
    fl.build(col, root, origin_mm=(0, 0, 0), cirku_anim="translate", axis="z", min=-6.0, max=0.0, continuous=False)
    meta = [{"id": "1", "label": "1", "type": "passive"}, {"id": "2", "label": "2", "type": "passive"}]
    return root, dict(category="sensors", name="Float switch", budget="module", pins=meta,
                      fidelity="behavioural", properties={"contact": "normally_open"})


def build_rain(part_id="rain_sensor", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 72.0, 40.0
    ids = ["VCC", "GND", "DO", "AO"]
    hx = -w / 2 + 1.8
    ys = [(1.5 - i) * PITCH for i in range(4)]
    silk = Silk(w, d, "M_PCB_Black")
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.1, y, pid, 0.95, align="LEFT")
    silk.text(-24.0, d / 2 - 3.0, "RAIN", 1.8)
    # the plate: two interleaved combs of nickel traces
    x0, x1 = -14.0, w / 2 - 2.0
    silk.rect(x0 + 0.6, 0, 1.2, d - 4.0, "#d2d5d8")
    silk.rect(x1 - 0.6, 0, 1.2, d - 4.0, "#d2d5d8")
    for i in range(12):
        y = -d / 2 + 3.0 + i * (d - 6.0) / 11
        off = 1.4 if i % 2 else -1.4
        silk.rect((x0 + x1) / 2 + off, y, x1 - x0 - 3.2, 1.3, "#d2d5d8")
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down_y(mb, hx, ys)
    chip(mb, -22.0, 6.0, top, 4.0, 3.0, 1.3, 4)
    passives(mb, [(-27.0, 9.0), (-27.0, -9.0), (-18.0, 11.0)], top)
    trimmer(col, root, mb, "sensitivity", -22.0, -5.0, top, size=5.5)
    mb.build(col, root)
    smd_led(col, root, "power", -28.0, 13.0, top, "#ff3020")
    smd_led(col, root, "do", -28.0, -13.0, top, "#38e05a")
    pins(col, root, ids, contacts)
    meta = pin_meta([("VCC", "power", 5), ("GND", "gnd", 0), ("DO", "digital", 5), ("AO", "analog", 5)])
    return root, dict(category="sensors", name="Rain sensor module", budget="module", pins=meta,
                      fidelity="behavioural", properties={"threshold": 0.3})


def build_valve(part_id="water_valve_12v", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="actuator")
    z = 12.0
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, z), 11.0, 34.0, "M_Plastic_White", segments=28, rot_deg=(0, 90, 0))
    mb.box_z0(0, 0, 0, 24.0, 18.0, 6.0, "M_Plastic_White")
    mb.cylinder((0, 0, z + 11.0), 14.0, 4.0, "M_Plastic_White", segments=28)
    mb.box_z0(0, 0, z + 13.0, 26.0, 24.0, 22.0, "M_Plastic_Black")
    mb.cylinder((0, 0, z + 36.0), 5.0, 3.0, "M_Metal_Steel", segments=20)
    # flow direction arrow on the body
    mb.box((-2.0, -10.98, z), (12.0, 0.2, 2.0), "M_Plastic_Blue")
    mb.box((5.0, -10.98, z), (4.2, 0.2, 4.2), "M_Plastic_Blue", rot_deg=(0, 45, 0))
    xin = _hose_barb(mb, -17.0, z, -1)
    xout = _hose_barb(mb, 17.0, z, 1)
    _leads(mb, col, root, ["positive", "negative"], ["M_Wire_Red", "M_Wire_Black"], 0, z + 24.0, 45.0)
    mb.build(col, root)
    make_empty("mount_in", root, col, (xin, 0, z), (0, -90, 0))
    make_empty("mount_out", root, col, (xout, 0, z), (0, 90, 0))
    meta = [{"id": "positive", "label": "+ (red)", "type": "power", "voltage": 12},
            {"id": "negative", "label": "- (black)", "type": "passive"}]
    return root, dict(category="actuators", name="Water valve 12 V", budget="module", pins=meta,
                      fidelity="behavioural", properties={"v_nominal": 12, "current_a": 0.4})


def build_flow(part_id="water_flow_sensor", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    z = 14.0
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, z), 16.0, 24.0, "M_Plastic_Black", segments=32, rot_deg=(90, 0, 0))
    mb.cylinder((0, 0, z), 9.0, 36.0, "M_Plastic_Black", segments=24, rot_deg=(0, 90, 0))
    mb.box_z0(0, 0, 0, 20.0, 20.0, 4.0, "M_Plastic_Black")
    mb.cylinder((0, -12.3, z), 13.0, 0.8, "M_Plastic_Grey", segments=32, rot_deg=(90, 0, 0))
    mb.box((-1.5, -12.85, z + 5.0), (11.0, 0.3, 1.6), "M_Plastic_White")
    mb.box((5.0, -12.85, z + 5.0), (3.2, 0.3, 3.2), "M_Plastic_White", rot_deg=(0, 45, 0))
    for i in range(4):
        a = math.radians(45 + i * 90)
        mb.cylinder((10.5 * math.cos(a), -12.9, z + 10.5 * math.sin(a)), 1.4, 0.6, "M_Metal_Steel", segments=10,
                    rot_deg=(90, 0, 0))
    xin = _hose_barb(mb, -18.0, z, -1)
    xout = _hose_barb(mb, 18.0, z, 1)
    _leads(mb, col, root, ["VCC", "GND", "SIG"], ["M_Wire_Red", "M_Wire_Black", "M_Plastic_Yellow"], 0, z + 13.0, 45.0)
    mb.build(col, root)
    make_empty("mount_in", root, col, (xin, 0, z), (0, -90, 0))
    make_empty("mount_out", root, col, (xout, 0, z), (0, 90, 0))
    meta = pin_meta([("VCC", "power", 5, "VCC (red)"), ("GND", "gnd", 0, "GND (black)"),
                     ("SIG", "digital", 5, "Signal (yellow)")])
    return root, dict(category="sensors", name="Water flow sensor (YF-S201 compatible)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"pulses_per_l": 450, "min_flow_lpm": 1, "max_flow_lpm": 30})


def build_turbidity(part_id="turbidity_sensor", tex_dir=None):
    """Origin = tips of the two prongs the light passes between."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    mb = MeshBuilder("body")
    for s in (-1, 1):
        mb.box_z0(s * 6.5, 0, 0, 6.0, 11.0, 18.0, "M_Plastic_Black")
        mb.box((s * 3.45, 0, 7.0), (0.15, 4.0, 4.0), "M_LED_Clear")
    mb.cylinder((0, 0, 23.0), 14.0, 10.0, "M_Plastic_Black", segments=32)
    mb.cylinder((0, 0, 30.0), 16.0, 4.0, "M_Rubber", segments=32)
    mb.cylinder((0, 0, 57.0), 3.0, 50.0, "M_Rubber", segments=12)
    mb.box_z0(0, 0, 82.0, 24.0, 12.0, 2.0, "M_PCB_Black")
    chip(mb, 6.0, 2.0, 84.0, 4.0, 3.0, 1.2, 4)
    _top_header(mb, col, root, ["VCC", "GND", "AO", "DO"], -4.0, 84.0)
    trimmer(col, root, mb, "sensitivity", -6.0, 3.0, 84.0, size=5.0)
    mb.build(col, root)
    meta = pin_meta([("VCC", "power", 5), ("GND", "gnd", 0), ("AO", "analog", 5), ("DO", "digital", 5)])
    return root, dict(category="sensors", name="Turbidity sensor (SEN0189 compatible)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"threshold_ntu": 1000})


def build_salinity(part_id="salinity_sensor", tex_dir=None):
    """Origin = tip of the conductivity probe."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    mb = MeshBuilder("body")
    mb.cylinder((0, 0, 10.0), 6.0, 20.0, "M_Glass", segments=24)
    for s in (-1, 1):
        mb.box((s * 2.2, 0, 9.0), (0.6, 5.0, 12.0), "M_Metal_Steel")
    mb.cylinder((0, 0, 45.0), 6.2, 50.0, "M_Plastic_Black", segments=24)
    mb.cylinder((0, 0, 73.0), 7.2, 6.0, "M_Plastic_Blue", segments=24)
    mb.cylinder((0, 0, 84.0), 2.5, 16.0, "M_Rubber", segments=12)
    mb.box_z0(0, 0, 92.0, 22.0, 14.0, 2.0, "M_PCB_Blue")
    chip(mb, 0, 3.0, 94.0, 4.0, 3.0, 1.2, 4)
    passives(mb, [(-7.0, 3.0), (7.0, 3.0)], 94.0)
    _top_header(mb, col, root, ["VCC", "GND", "AO"], -4.5, 94.0)
    mb.build(col, root)
    meta = pin_meta([("VCC", "power", 5), ("GND", "gnd", 0), ("AO", "analog", 5)])
    return root, dict(category="sensors", name="Salinity sensor (conductivity probe)", budget="module", pins=meta,
                      fidelity="behavioural", properties={"ec_max_ms_cm": 100})
