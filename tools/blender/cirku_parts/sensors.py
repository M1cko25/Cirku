"""Wave 2 sensors: DHT11/DHT22, bare LDR, LDR module, PIR (HC-SR501 style), ultrasonic (HC-SR04 style),
soil moisture probe + comparator module.

Sensing origins are `sense_<name>` empties; their +Z (glTF +Y) is the facing direction.
Breadboard parts: seating plane z = 0, pins point -Z, tips 6 mm below.
"""
from .common import PITCH, MeshBuilder, make_empty, make_pin, make_root, part_collection
from .materials import textured
from .module import (LEG_BELOW, SPACER, T, Silk, chip, header_down, header_up, header_xs, passives, pcb, pins,
                     smd_led, trimmer)
from .texture2d import Layout, label_texture


def _sense(col, root, name, loc, rot=(0, 0, 0), **props):
    return make_empty(f"sense_{name}", root, col, loc, rot, size=0.004, display="CONE", **props)


# --------------------------------------------------------------------------- DHT11 / DHT22

DHT = {
    "dht11": dict(w=12.0, d=5.5, h=15.5, case="#2f6fd0", name="DHT11 temperature & humidity",
                  props={"model": "DHT11", "temp_range": [0, 50], "humidity_range": [20, 90], "period_s": 1}),
    "dht22": dict(w=15.1, d=7.7, h=25.0, case="#f1f1ec", name="DHT22 temperature & humidity",
                  props={"model": "DHT22", "temp_range": [-40, 80], "humidity_range": [0, 100], "period_s": 2}),
}


def _grille(name, w, h, case_hex, tex_dir, rows, cols):
    lay = Layout((0, 0, w, h), background=case_hex)
    sx, sy = w / (cols + 1), h * 0.78 / (rows + 1)
    for r in range(rows):
        for c in range(cols):
            lay.rect(sx * (c + 1), h * 0.22 + sy * (r + 1), sx * 0.55, sy * 0.55, "#1a1a1a")
    return lay.render(f"{tex_dir}/{name}.png", 256)


def build_dht(part_id="dht22", tex_dir=None):
    p = DHT[part_id]
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d, h, z0 = p["w"], p["d"], p["h"], 3.0
    img = _grille(f"{part_id}_grille", w, h, p["case"], tex_dir, rows=6 if part_id == "dht22" else 4,
                  cols=5 if part_id == "dht22" else 4)
    textured(f"M_{part_id}_Case", img, 0.0, 0.55)
    textured(f"M_{part_id}_Plain", img, 0.0, 0.55)  # same image, used on the plain sides (edge colour)
    body = MeshBuilder("body")
    body.box_z0(0, 0, z0, w, d, h, f"M_{part_id}_Plain")
    body.decal((0, -d / 2 - 0.01, z0 + h / 2), (w, h), f"M_{part_id}_Case", facing="-y")
    body.build(col, root)
    legs = MeshBuilder("legs")
    xs = header_xs(4)
    for x in xs:
        legs.box_z0(x, 0, -LEG_BELOW, 0.5, 0.25, LEG_BELOW + z0 + 0.5, "M_Metal_Tin")
    legs.build(col, root)
    ids = ["VCC", "DATA", "NC", "GND"]
    for pid, x in zip(ids, xs):
        make_pin(pid, root, col, (x, 0, -LEG_BELOW), direction="down")
    _sense(col, root, "temp", (0, -d / 2, z0 + h * 0.6), (90, 0, 0), kind="temp", fov_deg=180.0, range_m=0.0)
    pin_meta = [{"id": "VCC", "label": "VCC", "type": "power", "voltage": 5}, {"id": "DATA", "label": "DATA", "type": "onewire", "voltage": 5},
                {"id": "NC", "label": "NC", "type": "nc", "voltage": 0}, {"id": "GND", "label": "GND", "type": "gnd", "voltage": 0}]
    return root, dict(category="sensors", name=p["name"], budget="module", pins=pin_meta, fidelity="behavioural",
                      properties=p["props"])


# --------------------------------------------------------------------------- LDR

def _ldr_head(mb, tex_dir, cx, cy, cz, facing_up=True):
    img_name = "ldr_track"
    lay = Layout((-2.6, -2.6, 2.6, 2.6), background="#e9e4d6")
    for i in range(7):  # zig-zag CdS track look
        y = -1.8 + i * 0.6
        lay.rect(0, y, 3.6, 0.28, "#b5452a")
    lay.rect(-2.0, 0, 0.6, 4.2, "#c9ccce")
    lay.rect(2.0, 0, 0.6, 4.2, "#c9ccce")
    img = lay.render(f"{tex_dir}/{img_name}.png", 128)
    textured("M_LDR_Face", img, 0.0, 0.2)
    mb.cylinder((cx, cy, cz - 0.9), 2.55, 1.8, "M_Plastic_White", segments=20)
    mb.decal((cx, cy, cz + 0.01), (3.8, 3.8), "M_LDR_Face", facing="+z")


def build_ldr(part_id="ldr", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    z_top = 5.0
    head = MeshBuilder("body")
    _ldr_head(head, tex_dir, 0, 0, z_top)
    head.build(col, root)
    legs = MeshBuilder("legs")
    for x in (-PITCH / 2, PITCH / 2):
        legs.cylinder((x, 0, (z_top - 1.8 - LEG_BELOW) / 2), 0.25, z_top - 1.8 + LEG_BELOW, "M_Metal_Tin", segments=6)
    legs.build(col, root)
    make_pin("1", root, col, (-PITCH / 2, 0, -LEG_BELOW), direction="down")
    make_pin("2", root, col, (PITCH / 2, 0, -LEG_BELOW), direction="down")
    _sense(col, root, "light", (0, 0, z_top), kind="light", fov_deg=120.0, range_m=0.0)
    return root, dict(category="sensors", name="Photoresistor (LDR)", budget="passive",
                      pins=[{"id": "1", "label": "1", "type": "passive"}, {"id": "2", "label": "2", "type": "passive"}],
                      fidelity="behavioural", properties={"r_dark_ohm": 1e6, "r_10lux_ohm": 10000, "gamma": 0.7})


def _lm393_module(col, root, part_id, w, d, ids, tex_dir, title, extra=None):
    """Comparator breakout (LM393 + trimmer + PWR/DO LEDs), header pins down at -X end."""
    silk = Silk(w, d, "M_PCB_Blue")
    hx = -w / 2 + 2.2
    ys = header_xs(len(ids))
    for pid, y in zip(ids, ys):
        silk.text(hx + 2.4, y, pid, 1.0, align="LEFT")
        silk.pad(hx, y)
    silk.hole(w / 2 - 3.0, 0, 1.5)
    silk.text(1.0, -d / 2 + 1.4, title, 1.0)
    silk.text(-1.5, d / 2 - 1.3, "PWR", 0.8)
    silk.text(3.0, d / 2 - 1.3, "DO", 0.8)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = []
    for y in ys:  # header along y at the -X end
        mb.box_z0(hx, y, 0, PITCH, PITCH, SPACER, "M_Plastic_Black")
        mb.box_z0(hx, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + SPACER + T + 1.0, "M_Metal_Gold")
        contacts.append((hx, y, -LEG_BELOW))
    chip(mb, 1.5, -1.5, top, 5.0, 4.0, 1.5, 4)
    passives(mb, [(-3.0, 2.0), (-3.0, -2.5), (5.0, 2.8), (-0.5, 3.5)], top)
    trimmer(col, root, mb, "sensitivity", 6.0, -1.0, top, size=5.5)
    if extra:
        extra(mb, top)
    mb.build(col, root)
    smd_led(col, root, "power", -1.5, d / 2 - 2.6, top, "#ff3020")
    smd_led(col, root, "do", 3.0, d / 2 - 2.6, top, "#38e05a")
    for pid, c in zip(ids, contacts):
        make_pin(pid, root, col, c, direction="down", pitch_mm=PITCH)
    return top


def _module_pin_meta(ids):
    meta = []
    for pid in ids:
        t = {"VCC": ("power", 5), "GND": ("gnd", 0), "AO": ("analog", 5), "DO": ("digital", 5),
             "OUT": ("digital", 5)}.get(pid, ("digital", 5))
        meta.append({"id": pid, "label": pid, "type": t[0], "voltage": t[1]})
    return meta


def build_ldr_module(part_id="ldr_module", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    ids = ["VCC", "GND", "DO", "AO"]
    w, d = 32.0, 14.0

    def ldr_on_edge(mb, top):
        _ldr_head(mb, tex_dir, w / 2 - 3.5, -3.5, top + 4.0)
        for x in (w / 2 - 4.6, w / 2 - 2.4):
            mb.box_z0(x, -3.5, top, 0.4, 0.4, 2.2, "M_Metal_Tin")

    top = _lm393_module(col, root, part_id, w, d, ids, tex_dir, "LIGHT", ldr_on_edge)
    _sense(col, root, "light", (w / 2 - 3.5, -3.5, top + 4.0), kind="light", fov_deg=120.0, range_m=0.0)
    return root, dict(category="sensors", name="Light sensor module (LDR)", budget="module", pins=_module_pin_meta(ids),
                      fidelity="behavioural", properties={"threshold": 0.5})


# --------------------------------------------------------------------------- soil moisture

def build_soil_module(part_id="soil_module", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    ids = ["VCC", "GND", "DO", "AO"]
    w, d = 32.0, 14.0

    def probe_header(mb, top):  # 2-pin header for the probe cable, pins up at +X end
        for y in (-PITCH / 2, PITCH / 2):
            mb.box_z0(w / 2 - 2.2, y, top, PITCH, PITCH, 2.5, "M_Plastic_Black")
            mb.box_z0(w / 2 - 2.2, y, top - 1.0, 0.64, 0.64, 9.5, "M_Metal_Gold")

    top = _lm393_module(col, root, part_id, w, d, ids, tex_dir, "SOIL", probe_header)
    for pid, y in (("probe_pos", PITCH / 2), ("probe_neg", -PITCH / 2)):
        make_pin(pid, root, col, (w / 2 - 2.2, y, top + 8.5), direction="up", pitch_mm=PITCH)
    meta = _module_pin_meta(ids) + [{"id": "probe_pos", "label": "+", "type": "analog", "voltage": 5},
                                    {"id": "probe_neg", "label": "-", "type": "gnd", "voltage": 0}]
    return root, dict(category="sensors", name="Soil moisture comparator module", budget="module", pins=meta,
                      fidelity="behavioural", properties={"threshold": 0.5})


def build_soil_probe(part_id="soil_probe", tex_dir=None):
    """Fork probe standing upright (prongs down into the soil). Origin = soil line at the fork top."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, prong_w, prong_l, head_h = 20.0, 5.0, 38.0, 22.0
    lay = Layout((0, 0, w, head_h + prong_l), background="#1f6b3a")
    for x in (prong_w / 2 + 0.4, w - prong_w / 2 - 0.4):
        lay.rect(x, prong_l / 2 + 1.0, prong_w - 1.6, prong_l - 1.0, "#d9b35a")
        lay.rect(x, prong_l + 4.0, 1.6, 8.0, "#d9b35a")
    lay.text(w / 2, prong_l + head_h * 0.45, "SOIL", 2.2, "#f2f2ee")
    img = lay.render(f"{tex_dir}/{part_id}_face.png", 512)
    textured(f"M_{part_id}_Face", img, 0.0, 0.4)
    mb = MeshBuilder("body")
    z_soil = 0.0
    mb.box((0, 0, z_soil + head_h / 2), (w, T, head_h), "M_PCB_Green")
    for s in (-1, 1):
        x = s * (w / 2 - prong_w / 2)
        mb.box((x, 0, z_soil - prong_l / 2), (prong_w, T, prong_l), "M_PCB_Green")
        mb.cylinder((x, 0, z_soil - prong_l - 1.0), prong_w / 2, T, "M_PCB_Green", segments=12, rot_deg=(90, 0, 0), smooth=False)
    # front face artwork as decals (head + each prong), sampling the matching part of the texture
    H = head_h + prong_l
    f = mb.decal((0, -T / 2 - 0.01, z_soil + head_h / 2), (w, head_h), f"M_{part_id}_Face", facing="-y")
    uv = mb._uv()
    for face in f:
        for loop in face.loops:
            u, v = loop[uv].uv
            loop[uv].uv = (u, (prong_l + v * head_h) / H)
    for s in (-1, 1):
        x = s * (w / 2 - prong_w / 2)
        f = mb.decal((x, -T / 2 - 0.01, z_soil - prong_l / 2), (prong_w, prong_l), f"M_{part_id}_Face", facing="-y")
        for face in f:
            for loop in face.loops:
                u, v = loop[uv].uv
                loop[uv].uv = ((x + w / 2 - prong_w / 2 + u * prong_w) / w, v * prong_l / H)
    # 2-pin header on top, pins up
    for y_off in (-PITCH / 2, PITCH / 2):
        mb.box_z0(y_off, 0, z_soil + head_h, PITCH, PITCH, 2.5, "M_Plastic_Black")
        mb.box_z0(y_off, 0, z_soil + head_h - 1.0, 0.64, 0.64, 9.5, "M_Metal_Gold")
    mb.build(col, root)
    for pid, x in (("probe_pos", PITCH / 2), ("probe_neg", -PITCH / 2)):
        make_pin(pid, root, col, (x, 0, z_soil + head_h + 8.5), direction="up", pitch_mm=PITCH)
    _sense(col, root, "moisture", (0, 0, z_soil - prong_l / 2), (180, 0, 0), kind="moisture", fov_deg=0.0, range_m=0.0)
    return root, dict(category="sensors", name="Soil moisture probe", budget="module",
                      pins=[{"id": "probe_pos", "label": "+", "type": "analog", "voltage": 5},
                            {"id": "probe_neg", "label": "-", "type": "gnd", "voltage": 0}],
                      fidelity="behavioural", properties={"dry_ohm": 1e6, "wet_ohm": 1000})


# --------------------------------------------------------------------------- PIR

def build_pir(part_id="pir_hcsr501", tex_dir=None):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, d = 32.0, 24.0
    ids = ["VCC", "OUT", "GND"]
    silk = Silk(w, d, "M_PCB_Green")
    for (x, y) in ((-w / 2 + 2.5, -d / 2 + 2.5), (w / 2 - 2.5, -d / 2 + 2.5), (-w / 2 + 2.5, d / 2 - 2.5), (w / 2 - 2.5, d / 2 - 2.5)):
        silk.hole(x, y, 1.0)
    ys = header_xs(3)
    for pid, x in zip(ids, ys):
        silk.text(x, -d / 2 + 4.6, pid, 0.9)
    silk.text(w / 2 - 4.0, 5.5, "SENS", 0.8)
    silk.text(w / 2 - 4.0, -0.5, "TIME", 0.8)
    top = pcb(col, root, part_id, w, d, silk, tex_dir)
    mb = MeshBuilder("components")
    contacts = header_down(mb, ys, -d / 2 + 1.6)
    trimmer(col, root, mb, "sensitivity", w / 2 - 4.5, 3.5, top, size=4.5)
    trimmer(col, root, mb, "delay", w / 2 - 4.5, -2.5, top, size=4.5)
    mb.build(col, root)
    dome = MeshBuilder("dome")
    dx = -3.0
    dome.box_z0(dx, 0, top, 23.0, 23.0, 3.0, "M_Fresnel")
    dome.hemisphere((dx, 0, top + 3.0), 11.0, "M_Fresnel", u=24, v=8)
    dome.build(col, root)
    pins(col, root, ids, contacts)
    _sense(col, root, "cone", (dx, 0, top + 14.0), kind="pir", fov_deg=110.0, range_m=7.0)
    return root, dict(category="sensors", name="PIR motion sensor (HC-SR501 compatible)", budget="module",
                      pins=_module_pin_meta(ids), fidelity="behavioural",
                      properties={"delay_s": 5, "retrigger": True, "range_m": 7})


# --------------------------------------------------------------------------- HC-SR04

def build_ultrasonic(part_id="ultrasonic_hcsr04", tex_dir=None):
    """Board stands upright in the breadboard, transducers facing -Y."""
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    w, h = 45.0, 20.0
    ids = ["VCC", "TRIG", "ECHO", "GND"]
    xs = header_xs(4)
    zb = SPACER + 1.0  # board bottom edge (pins come out of the bottom edge, bent down)
    lay = Layout((0, 0, w, h), background="#0f6f8f")
    for x, label in zip(xs, ["Vcc", "Trig", "Echo", "Gnd"]):
        lay.text(w / 2 + x, 2.6, label, 1.1, "#f2f2ee", rot=90)
    lay.text(w / 2, h - 2.0, "ULTRASONIC", 1.4, "#f2f2ee")
    for (x, y) in ((1.8, 1.8), (w - 1.8, 1.8), (1.8, h - 1.8), (w - 1.8, h - 1.8)):
        lay.disc(x, y, 1.6, "#c9ccce")
        lay.disc(x, y, 1.0, "#101010")
    lay.text(5.5, h / 2, "T", 1.6, "#f2f2ee")
    lay.text(w - 5.5, h / 2, "R", 1.6, "#f2f2ee")
    img = lay.render(f"{tex_dir}/{part_id}_silk.png", 512)
    textured(f"M_{part_id}_Silk", img, 0.0, 0.45)
    mb = MeshBuilder("pcb")
    mb.box((0, 0, zb + h / 2), (w, T, h), "M_PCB_Blue")
    mb.decal((0, -T / 2 - 0.01, zb + h / 2), (w, h), f"M_{part_id}_Silk", facing="-y")
    mb.build(col, root)
    parts = MeshBuilder("transducers")
    grille = Layout((-8, -8, 8, 8), background="#2a2a2a")
    for i in range(-7, 8):
        grille.line(-8, i, 8, i, 0.25, "#8a8d90")
        grille.line(i, -8, i, 8, 0.25, "#8a8d90")
    gimg = grille.render(f"{tex_dir}/{part_id}_mesh.png", 256)
    textured(f"M_{part_id}_Mesh", gimg, 0.4, 0.45)
    for sx in (-1, 1):
        x = sx * 13.0
        parts.cylinder((x, -T / 2 - 6.0, zb + h / 2), 8.0, 12.0, "M_Metal_Steel", segments=28, rot_deg=(90, 0, 0))
        parts.cylinder((x, -T / 2 - 12.0, zb + h / 2), 6.6, 0.1, f"M_{part_id}_Mesh", segments=28, rot_deg=(90, 0, 0), smooth=False)
        # flat UV for the grille disc front
    parts.box((0, -T / 2 - 1.8, zb + h - 4.0), (10.0, 3.5, 4.0), "M_Metal_Steel")  # crystal can
    # header: pins out of the bottom edge, straight down
    parts.box_z0(0, 0, 0, 4 * PITCH, PITCH, SPACER, "M_Plastic_Black")
    for x in xs:
        parts.box_z0(x, 0, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + zb + 2.5, "M_Metal_Gold")
    pb = parts
    # planar UVs for grille discs: map x/z around each centre
    uv = pb._uv()
    for f in pb.bm.faces:
        if pb.mats[f.material_index] == f"M_{part_id}_Mesh":
            for loop in f.loops:
                co = loop.vert.co * 1000
                cx = 13.0 if co.x > 0 else -13.0
                loop[uv].uv = ((co.x - cx + 8) / 16, (co.z - zb - h / 2 + 8) / 16)
    pb.build(col, root)
    for pid, x in zip(ids, xs):
        make_pin(pid, root, col, (x, 0, -LEG_BELOW), direction="down", pitch_mm=PITCH)
    _sense(col, root, "beam", (0, -T / 2 - 12.0, zb + h / 2), (90, 0, 0), kind="ultrasonic", fov_deg=15.0, range_m=4.0)
    meta = [{"id": "VCC", "label": "Vcc", "type": "power", "voltage": 5}, {"id": "TRIG", "label": "Trig", "type": "digital", "voltage": 5},
            {"id": "ECHO", "label": "Echo", "type": "digital", "voltage": 5}, {"id": "GND", "label": "Gnd", "type": "gnd", "voltage": 0}]
    return root, dict(category="sensors", name="Ultrasonic distance sensor (HC-SR04 compatible)", budget="module",
                      pins=meta, fidelity="behavioural", properties={"range_min_m": 0.02, "range_max_m": 4.0,
                                                                     "beam_deg": 15})


_ = (header_up, label_texture)
