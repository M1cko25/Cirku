"""breadboard family: full 830, half 400, mini 170.

Root origin = underside centre (sits on a table). Holes are a texture, not geometry. The model carries
anchor empties (pin_a1, pin_j<last>, first/last hole of each rail) plus a `grid` custom property
(glTF extras) with every hole position, so the app generates holes and net strips itself.

Layout in Blender (mm, part-local): columns 1..N along +X; rows a..e at -Y, f..j at +Y, with a
7.62 mm channel between e and f; power rails beyond row a (bottom) and row j (top).
Coordinates in `grid` are given in the glTF / three.js frame (Y-up, metres): x = Blender x,
y = Blender z, z = -(Blender y).
"""
import os

from .common import MM, PITCH, MeshBuilder, make_pin, make_root, part_collection, planar_uv
from .materials import textured
from .texture2d import Layout

ROWS = "abcdefghij"
ROW_Y = {r: (-(3.81 + (4 - i) * PITCH) if i < 5 else (3.81 + (i - 5) * PITCH)) for i, r in enumerate(ROWS)}

KINDS = {
    "830": dict(cols=63, size=(165.1, 54.6), height=8.5, rails=True, rail_groups=10, tex=2048),
    "400": dict(cols=30, size=(82.5, 54.6), height=8.5, rails=True, rail_groups=5, tex=1024),
    "170": dict(cols=17, size=(46.0, 35.5), height=8.5, rails=False, rail_groups=0, tex=1024),
}

RAIL_Y = {  # Blender y (mm); outer rails are the ones nearest the board edge
    "bottom_neg": ROW_Y["a"] - 3 * PITCH - PITCH,   # outer
    "bottom_pos": ROW_Y["a"] - 3 * PITCH,           # inner
    "top_pos": ROW_Y["j"] + 3 * PITCH,              # inner
    "top_neg": ROW_Y["j"] + 3 * PITCH + PITCH,      # outer
}
RAIL_COLOR = {"pos": "#d42a24", "neg": "#2a52c8"}


def _col_x(cols):
    return [(-(cols - 1) / 2 + c) * PITCH for c in range(cols)]


def _rail_x(groups):
    n = groups * 6 - 1  # 5 holes + 1 gap per group, no trailing gap
    xs = []
    for g in range(groups):
        for k in range(5):
            xs.append((-(n - 1) / 2 + g * 6 + k) * PITCH)
    return xs


def _texture(kind, p, out_dir):
    W, H = p["size"]
    lay = Layout((-W / 2, -H / 2, W / 2, H / 2), background="#f2f0ea")
    hole = "#2a2a2a"
    xs = _col_x(p["cols"])
    # channel shading
    lay.rect(0, 0, W, 2.4, "#dedbd3")
    for x in xs:
        for r in ROWS:
            lay.rect(x, ROW_Y[r], 1.15, 1.15, hole)
    # column numbers (1, 5, 10, ...) on both sides, row letters at both ends
    for i, x in enumerate(xs, start=1):
        if i == 1 or i % 5 == 0:
            for y in (ROW_Y["a"] - 1.9, ROW_Y["j"] + 1.9):
                lay.text(x, y, str(i), 1.3, "#6b6b6b")
    for r in ROWS:
        for x in (xs[0] - 2.4, xs[-1] + 2.4):
            lay.text(x, ROW_Y[r], r, 1.4, "#6b6b6b")
    if p["rails"]:
        rx = _rail_x(p["rail_groups"])
        for name, y in RAIL_Y.items():
            pol = "pos" if name.endswith("pos") else "neg"
            for x in rx:
                lay.rect(x, y, 1.15, 1.15, hole)
            # coloured line on the outside of each rail pair
            off = (PITCH * 0.75) * (1 if name.startswith("top") else -1)
            if (name.startswith("bottom") and pol == "neg") or (name.startswith("top") and pol == "neg"):
                lay.line(rx[0] - 1, y + off, rx[-1] + 1, y + off, 0.45, RAIL_COLOR[pol])
            else:
                lay.line(rx[0] - 1, y - off, rx[-1] + 1, y - off, 0.45, RAIL_COLOR[pol])
            sign = "+" if pol == "pos" else "-"
            lay.text(rx[0] - 3.0, y, sign, 2.0, RAIL_COLOR[pol])
            lay.text(rx[-1] + 3.0, y, sign, 2.0, RAIL_COLOR[pol])
    return lay.render(os.path.join(out_dir, f"breadboard_{kind}_top.png"), p["tex"])


def build(part_id="breadboard_830", kind="830", tex_dir=None):
    p = KINDS[kind]
    col = part_collection(part_id)
    W, H = p["size"]
    h = p["height"]
    root = make_root(part_id, col, cirku_class="breadboard")

    img = _texture(kind, p, tex_dir)
    textured("M_Breadboard_Top", img, 0.0, 0.6)

    # body: base + two top slabs leaving a 2.4 mm wide, 1 mm deep centre channel
    mb = MeshBuilder("body")
    mb.box_z0(0, 0, 0, W, H, h - 1.0, "M_Breadboard")
    ch = 2.4
    slab = (H - ch) / 2
    mb.box_z0(0, -(ch / 2 + slab / 2), h - 1.0, W, slab, 1.0, "M_Breadboard_Top")
    mb.box_z0(0, (ch / 2 + slab / 2), h - 1.0, W, slab, 1.0, "M_Breadboard_Top")
    ob = mb.build(col, root)
    top_faces = {poly.index for poly in ob.data.polygons
                 if ob.data.materials[poly.material_index].name == "M_Breadboard_Top"}
    planar_uv(ob, rect_mm=(-W / 2, -H / 2, W / 2, H / 2), faces=None)
    # base underside/side faces reuse the UVs harmlessly (base material has no texture)
    _ = top_faces

    xs = _col_x(p["cols"])
    last = p["cols"]
    make_pin("a1", root, col, (xs[0], ROW_Y["a"], h), direction="up")
    make_pin(f"j{last}", root, col, (xs[-1], ROW_Y["j"], h), direction="up")

    def gl(x, y):  # Blender mm -> glTF metres (x, y_up, z)
        return [round(x * MM, 6), round(h * MM, 6), round(-y * MM, 6)]

    grid = {
        "frame": "gltf_y_up_metres",
        "pitch_mm": PITCH,
        "columns": last,
        "rows": list(ROWS),
        "hole_top_y": round(h * MM, 6),
        "column_x": [round(x * MM, 6) for x in xs],
        "row_z": {r: round(-ROW_Y[r] * MM, 6) for r in ROWS},
        "strips": [{"rows": "abcde", "per_column": True}, {"rows": "fghij", "per_column": True}],
        "rails": [],
    }
    if p["rails"]:
        rx = _rail_x(p["rail_groups"])
        for name, y in RAIL_Y.items():
            pol = "pos" if name.endswith("pos") else "neg"
            grid["rails"].append({"id": name, "polarity": pol, "z": round(-y * MM, 6),
                                  "x": [round(x * MM, 6) for x in rx]})
            make_pin(f"{name}_1", root, col, (rx[0], y, h), direction="up")
            make_pin(f"{name}_{len(rx)}", root, col, (rx[-1], y, h), direction="up")
        # 830/400 rails are continuous along the board on modern boards; split variants can set this False
        grid["rails_continuous"] = True
    import json
    root["grid"] = json.dumps(grid)  # string keeps nested lists intact through the exporter
    root["cirku_breadboard"] = kind

    pins = [{"id": o.name[4:], "label": o.name[4:], "type": "anchor"} for o in col.objects if o.name.startswith("pin_")]
    return root, dict(category="prototyping", name=f"Breadboard {kind}", budget="breadboard", pins=pins,
                      fidelity="logic-level", properties={"holes": "from grid extras"},
                      expected_pins=[pp["id"] for pp in pins])
