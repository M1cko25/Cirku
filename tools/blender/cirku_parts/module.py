"""module_pcb family helpers: the base of every breakout module (sensors, drivers, displays).

Breadboard modules lie flat with a straight male header pointing down. Seating plane z = 0 is the
breadboard surface: a 2.5 mm plastic spacer sits on it, the PCB sits on the spacer, pin tips are
6 mm below z = 0 and point -Z (same as through-hole parts). The silkscreen (mask colour, labels,
pad rings, holes) is one texture drawn with texture2d.Layout and laid on the PCB top as a decal.
"""
import math

from .common import PITCH, MeshBuilder, make_empty, make_pin
from .materials import emit_material, textured
from .texture2d import Layout

SPACER = 2.5
T = 1.6
LEG_BELOW = 6.0

MASK_HEX = {"M_PCB_Blue": "#0f6f8f", "M_PCB_Green": "#1f6b3a", "M_PCB_Black": "#1a1a1a",
            "M_PCB_Purple": "#5b2a86", "M_PCB_Red": "#a3231f"}


def header_xs(n, cx=0.0):
    return [cx + (i - (n - 1) / 2) * PITCH for i in range(n)]


class Silk:
    """Silkscreen layout in PCB-local mm (origin = PCB centre)."""

    def __init__(self, w, d, mask="M_PCB_Blue"):
        self.w, self.d, self.mask = w, d, mask
        self.lay = Layout((-w / 2, -d / 2, w / 2, d / 2), background=MASK_HEX[mask])

    def text(self, x, y, s, size=1.2, rot=0.0, color="#f2f2ee", align="CENTER"):
        self.lay.text(x, y, s, size, color, align=align, rot=rot)

    def hole(self, x, y, r=1.5):
        self.lay.disc(x, y, r + 0.7, "#c9ccce")
        self.lay.disc(x, y, r, "#101010")

    def pad(self, x, y, r=0.85):
        self.lay.disc(x, y, r, "#c9ccce")

    def box(self, x, y, w, h, color="#f2f2ee", lw=0.2):
        for a, b in (((x - w / 2, y - h / 2), (x + w / 2, y - h / 2)), ((x + w / 2, y - h / 2), (x + w / 2, y + h / 2)),
                     ((x + w / 2, y + h / 2), (x - w / 2, y + h / 2)), ((x - w / 2, y + h / 2), (x - w / 2, y - h / 2))):
            self.lay.line(*a, *b, lw, color)

    def rect(self, x, y, w, h, color):
        self.lay.rect(x, y, w, h, color)

    def line(self, x0, y0, x1, y1, w, color):
        self.lay.line(x0, y0, x1, y1, w, color)


def pcb(col, root, part_id, w, d, silk, tex_dir, z0=SPACER, mask=None, px=512, name="pcb"):
    """Flat PCB w x d at z0..z0+T, top textured with the silkscreen. Returns top z."""
    mask = mask or silk.mask
    img = silk.lay.render(f"{tex_dir}/{part_id}_silk.png", px)
    textured(f"M_{part_id}_Silk", img, 0.0, 0.45)
    mb = MeshBuilder(name)
    mb.box_z0(0, 0, z0, w, d, T, mask)
    mb.decal((0, 0, z0 + T + 0.005), (w, d), f"M_{part_id}_Silk", facing="+z")
    mb.build(col, root)
    return z0 + T


def header_down(mb, xs, y, z_board=SPACER, mat="M_Metal_Gold"):
    """Male header pointing down into the breadboard: spacer under the PCB, pins through it."""
    sx = max(xs) - min(xs) + PITCH
    cx = (max(xs) + min(xs)) / 2
    mb.box_z0(cx, y, 0, sx, PITCH, z_board, "M_Plastic_Black")
    for x in xs:
        mb.box_z0(x, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + z_board + T + 1.0, mat)
    return [(x, y, -LEG_BELOW) for x in xs]


def header_up(mb, xs, y, z_top, length=6.0, mat="M_Metal_Gold"):
    """Male header pointing up (for female jumper ends). Contact = pin tip."""
    sx = max(xs) - min(xs) + PITCH
    cx = (max(xs) + min(xs)) / 2
    mb.box_z0(cx, y, z_top, sx, PITCH, 2.5, "M_Plastic_Black")
    for x in xs:
        mb.box_z0(x, y, z_top - T - 1.0, 0.64, 0.64, length + 2.5 + T + 1.0, mat)
    return [(x, y, z_top + 2.5 + length) for x in xs]


def pins(col, root, ids, contacts, direction="down"):
    for pid, c in zip(ids, contacts):
        make_pin(pid, root, col, c, direction=direction, pitch_mm=PITCH)


def side_pin(col, root, pid, loc, axis="+x"):
    """Pin whose wire leaves sideways (screw terminal opening, solder pad at a strip end)."""
    rot = {"+x": (0, 90, 0), "-x": (0, -90, 0), "+y": (-90, 0, 0), "-y": (90, 0, 0)}[axis]
    return make_empty(f"pin_{pid}", root, col, loc, rot)


def smd_led(col, root, name, x, y, z, lit, size=(1.6, 0.8, 0.6)):
    emit_material(name, lit)
    m = MeshBuilder(f"light_{name}")
    m.box_z0(x, y, z, *size, f"M_Emit_{name}")
    m.build(col, root, channel="single")


def chip(mb, x, y, z, w, d, h=1.5, legs_per_side=4, rot90=False):
    """SOIC-style chip with gull-wing legs on the long sides."""
    if rot90:
        w, d = d, w
    mb.box_z0(x, y, z, w, d, h, "M_Chip")
    n = legs_per_side
    for i in range(n):
        o = (i - (n - 1) / 2) * 1.27
        for s in (-1, 1):
            if rot90:
                mb.box_z0(x + s * (w / 2 + 0.35), y + o, z, 0.7, 0.4, 0.3, "M_Metal_Tin")
            else:
                mb.box_z0(x + o, y + s * (d / 2 + 0.35), z, 0.4, 0.7, 0.3, "M_Metal_Tin")


def passives(mb, pts, z, mat="M_Ceramic_Tan"):
    for (x, y) in pts:
        mb.box_z0(x, y, z, 1.6, 0.8, 0.45, mat)


def trimmer(col, root, mb, name, x, y, z, size=6.5):
    """3296-style blue multi-turn trimmer body + brass screw as a control (rotate z)."""
    mb.box_z0(x, y, z, size, size * 0.7, 4.5, "M_Plastic_Blue")
    sx = x + size * 0.3
    top = z + 4.5
    c = MeshBuilder(f"ctrl_{name}")
    c.cylinder((sx, y, top + 0.4), 1.1, 0.8, "M_Metal_Brass", segments=12)
    c.box((sx, y, top + 0.81), (1.8, 0.35, 0.05), "M_Hole")
    c.build(col, root, origin_mm=(sx, y, top), cirku_ctrl="rotate", axis="z", min=0.0, max=3600.0, detents=0)


def circle_pts(n, r, start_deg=90.0):
    return [(r * math.cos(math.radians(start_deg + i * 360 / n)), r * math.sin(math.radians(start_deg + i * 360 / n)))
            for i in range(n)]


def header_down_y(mb, x, ys, z_board=SPACER, mat="M_Metal_Gold"):
    """header_down with the row running along Y (pins at the -X / +X end of a module)."""
    for y in ys:
        mb.box_z0(x, y, 0, PITCH, PITCH, z_board, "M_Plastic_Black")
        mb.box_z0(x, y, -LEG_BELOW, 0.64, 0.64, LEG_BELOW + z_board + T + 1.0, mat)
    return [(x, y, -LEG_BELOW) for y in ys]


def screw_terminal(mb, x, y, z, n, facing="+x", pitch=5.0, depth=7.5, height=10.0, mat="M_Plastic_Blue"):
    """n-way screw terminal block on a PCB top at z. Wire openings face `facing` (+x/-x/+y/-y).
    Returns the opening contact points in order along +Y (for +-x) or +X (for +-y); use side_pin with the same axis."""
    along_y = facing in ("+x", "-x")
    s = 1 if facing in ("+x", "+y") else -1
    offs = [(i - (n - 1) / 2) * pitch for i in range(n)]
    if along_y:
        mb.box_z0(x, y, z, depth, n * pitch, height, mat)
    else:
        mb.box_z0(x, y, z, n * pitch, depth, height, mat)
    pts = []
    zc = z + height * 0.4
    for o in offs:
        if along_y:
            sx, sy = x - s * 0.5, y + o
            mb.box((x + s * (depth / 2 + 0.01), sy, zc), (0.05, 3.2, 3.2), "M_Hole")
            pts.append((x + s * depth / 2, sy, zc))
        else:
            sx, sy = x + o, y - s * 0.5
            mb.box((sx, y + s * (depth / 2 + 0.01), zc), (3.2, 0.05, 3.2), "M_Hole")
            pts.append((sx, y + s * depth / 2, zc))
        mb.cylinder((sx, sy, z + height + 0.2), 1.6, 0.6, "M_Metal_Steel", segments=12)
        mb.box((sx, sy, z + height + 0.52), (2.6, 0.4, 0.05), "M_Hole")
    return pts


def wire_leads(mb, x0, y0, z0, length, colors=("M_Wire_Red", "M_Wire_Black"), gap=1.6, axis="-x"):
    """Loose wires leaving a part along `axis` (-x/+x/-y), tinned ends. Returns the tip points."""
    s = -1 if axis.startswith("-") else 1
    n = len(colors)
    tips = []
    for i, c in enumerate(colors):
        o = (i - (n - 1) / 2) * gap
        if axis.endswith("x"):
            mb.cylinder((x0 + s * length / 2, y0 + o, z0), 0.6, length, c, segments=6, rot_deg=(0, 90, 0))
            mb.cylinder((x0 + s * (length + 2.0), y0 + o, z0), 0.3, 4.0, "M_Metal_Tin", segments=6, rot_deg=(0, 90, 0))
            tips.append((x0 + s * (length + 4.0), y0 + o, z0))
        else:
            mb.cylinder((x0 + o, y0 + s * length / 2, z0), 0.6, length, c, segments=6, rot_deg=(90, 0, 0))
            mb.cylinder((x0 + o, y0 + s * (length + 2.0), z0), 0.3, 4.0, "M_Metal_Tin", segments=6, rot_deg=(90, 0, 0))
            tips.append((x0 + o, y0 + s * (length + 4.0), z0))
    return tips


def pin_meta(spec):
    """[(id, type, voltage[, label])] -> part.json pin list."""
    out = []
    for s in spec:
        out.append({"id": s[0], "label": s[3] if len(s) > 3 else s[0], "type": s[1], "voltage": s[2]})
    return out
