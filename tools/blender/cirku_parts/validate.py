"""Asset-standard checks (3D Asset Plan, section 3). Returns a report dict; `ok` is False on any error."""
import re

import bpy

from .common import descendants, triangle_count

BUDGETS = {  # class: (max triangles, max texture px)
    "passive": (1500, 256),
    "module": (8000, 1024),
    "small_board": (20000, 2048),
    "large_board": (40000, 2048),
    "breadboard": (6000, 2048),
}
PREFIXES = ("pin_", "ctrl_", "anim_", "light_", "screen", "sense_", "col_", "mount_")
CTRL_KINDS = {"press", "rotate", "slide", "toggle"}


def validate(root, budget, expected_pins):
    errors, warnings = [], []
    roots = [o for o in bpy.data.objects if o.name.startswith("part_")]
    if len(roots) != 1:
        errors.append(f"expected 1 root part_ object, found {len(roots)}")
    if root.get("cirku_part") is None or root.get("cirku_version") is None:
        errors.append("root missing cirku_part / cirku_version")
    kids = descendants(root)
    strays = [o.name for o in bpy.data.objects if o is not root and o not in kids]
    if strays:
        errors.append(f"objects not under the root: {strays}")

    tris = 0
    max_tex = 0
    for o in kids:
        if o.type == "MESH":
            tris += triangle_count(o)
            if any(abs(s - 1.0) > 1e-6 for s in o.scale):
                errors.append(f"{o.name}: unapplied scale {tuple(o.scale)}")
            if o.modifiers:
                errors.append(f"{o.name}: modifiers left on ({[m.type for m in o.modifiers]})")
            tiny = sum(1 for p in o.data.polygons if p.area < 1e-11)  # < 0.00001 mm^2: broken scale
            if tiny:
                errors.append(f"{o.name}: {tiny} degenerate faces (check mm/m scaling)")
            if not o.data.materials:
                errors.append(f"{o.name}: no material")
            for m in o.data.materials:
                if m is None or not m.node_tree or "Principled BSDF" not in m.node_tree.nodes:
                    errors.append(f"{o.name}: material {m and m.name} is not Principled BSDF")
                    continue
                for n in m.node_tree.nodes:
                    if n.type == "TEX_IMAGE" and n.image:
                        max_tex = max(max_tex, *n.image.size)
            named = o.name.startswith(PREFIXES)
            if o.name.startswith("light_"):
                if not all(m.name.startswith("M_Emit_") for m in o.data.materials):
                    errors.append(f"{o.name}: light_ mesh must use M_Emit_* materials only")
                for m in o.data.materials:
                    if m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value != 0:
                        errors.append(f"{m.name}: emission must be 0 (dark) by default")
            if o.name.startswith("ctrl_"):
                if o.get("cirku_ctrl") not in CTRL_KINDS:
                    errors.append(f"{o.name}: cirku_ctrl must be one of {sorted(CTRL_KINDS)}")
                for k in ("axis", "min", "max"):
                    if k not in o:
                        errors.append(f"{o.name}: missing {k}")
            if o.name.startswith("anim_") and o.get("cirku_anim") not in ("rotate", "translate"):
                errors.append(f"{o.name}: cirku_anim must be rotate/translate")
            _ = named
        elif o.type == "EMPTY":
            if not o.name.startswith(PREFIXES):
                warnings.append(f"{o.name}: empty without a known prefix")
        else:
            errors.append(f"{o.name}: object type {o.type} not allowed (cameras/lights stay out of parts)")

    pins = sorted(o.name[4:] for o in kids if o.type == "EMPTY" and o.name.startswith("pin_"))
    missing = sorted(set(expected_pins) - set(pins))
    extra = sorted(set(pins) - set(expected_pins))
    if missing:
        errors.append(f"pins missing: {missing}")
    if extra:
        errors.append(f"pins not in part.json: {extra}")
    if len(set(pins)) != len(pins):
        errors.append("duplicate pin ids")
    for p in pins:
        if not re.fullmatch(r"[A-Za-z0-9_]+", p):
            errors.append(f"pin id '{p}' has characters outside [A-Za-z0-9_]")

    max_tris, max_px = BUDGETS[budget]
    if tris > max_tris:
        errors.append(f"triangles {tris} > budget {max_tris} ({budget})")
    if max_tex > max_px:
        errors.append(f"texture {max_tex}px > budget {max_px}px ({budget})")

    return {"part": root.get("cirku_part"), "ok": not errors, "errors": errors, "warnings": warnings,
            "triangles": tris, "budget": budget, "max_triangles": max_tris,
            "max_texture_px": max_tex, "pins": len(pins)}
