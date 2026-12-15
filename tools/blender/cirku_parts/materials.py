"""Shared PBR material library. Names are a contract with the app (it recolours/instances by name).

Every material is a plain Principled BSDF so the glTF exporter maps it to metallic-roughness.
`tools/blender/materials.blend` is generated from this file (build_materials.py); generators call
ensure_materials() so they run without it.
"""
import bpy

# name: (base colour sRGB hex, metallic, roughness, extra)
# Metals use metallic 0.4, not 1.0: the app lights scenes with lamps only (no environment map), and a
# fully metallic surface with nothing to reflect renders near-black. 0.4 keeps a silver sheen everywhere.
LIBRARY = {
    "M_PCB_Blue":      ("#0f6f8f", 0.0, 0.45, {}),
    "M_PCB_Green":     ("#1f6b3a", 0.0, 0.45, {}),
    "M_PCB_Black":     ("#1a1a1a", 0.0, 0.45, {}),
    "M_PCB_Purple":    ("#5b2a86", 0.0, 0.45, {}),
    "M_Metal_Tin":     ("#d2d5d8", 0.4, 0.35, {}),
    "M_Metal_Gold":    ("#dcb04a", 0.4, 0.30, {}),
    "M_Metal_Steel":   ("#c4c8cc", 0.4, 0.35, {}),
    "M_Plastic_Black": ("#141414", 0.0, 0.55, {}),
    "M_Plastic_White": ("#e8e8e4", 0.0, 0.50, {}),
    "M_Plastic_Blue":  ("#1d4fa8", 0.0, 0.45, {}),
    "M_Plastic_Red":   ("#b3211b", 0.0, 0.45, {}),
    "M_Plastic_Grey":  ("#5a5c5e", 0.0, 0.50, {}),
    "M_Breadboard":    ("#f2f0ea", 0.0, 0.60, {}),
    "M_Glass":         ("#dfe8ea", 0.0, 0.05, {"alpha": 0.35}),
    "M_Rubber":        ("#202020", 0.0, 0.85, {}),
    "M_Hole":          ("#050505", 0.0, 0.90, {}),
    "M_Chip":          ("#1c1c1e", 0.0, 0.40, {}),
    "M_Ceramic_Tan":   ("#c8a46a", 0.0, 0.55, {}),
    "M_Cap_Blue":      ("#2b4f9e", 0.0, 0.40, {}),
    # LED lens: colour is set at runtime from the part's `color` property; red here as default.
    "M_LED_Lens":      ("#d0201a", 0.0, 0.25, {"alpha": 0.80}),
    "M_LED_Diffused":  ("#f4f4f2", 0.0, 0.40, {"alpha": 0.85}),
    "M_Cap_Ceramic":   ("#d9822b", 0.0, 0.55, {}),
    "M_Glass_Diode":   ("#c8542a", 0.0, 0.08, {"alpha": 0.75}),
    "M_Metal_Brass":   ("#d2aa55", 0.4, 0.35, {}),
    "M_Screen":        ("#06080a", 0.0, 0.12, {}),
    "M_Servo_Blue":    ("#2a62c9", 0.0, 0.30, {"alpha": 0.88}),
    "M_Fresnel":       ("#efeee8", 0.0, 0.55, {"alpha": 0.92}),
    "M_Wire_Red":      ("#c0201a", 0.0, 0.50, {}),
    "M_Wire_Black":    ("#161616", 0.0, 0.50, {}),
    "M_Wire_Brown":    ("#5a3118", 0.0, 0.50, {}),
    "M_Wire_Orange":   ("#e0751c", 0.0, 0.50, {}),
    "M_LED_Pixel":     ("#f3f3ef", 0.0, 0.35, {}),
    "M_PCB_Red":       ("#a3231f", 0.0, 0.45, {}),
    "M_Plastic_Yellow": ("#f2c230", 0.0, 0.45, {}),
    "M_LED_Clear":     ("#e8f0f4", 0.0, 0.10, {"alpha": 0.70}),
    "M_Battery_Wrap":  ("#2b6fc0", 0.0, 0.35, {}),
    "M_Aluminium":     ("#2a2b2e", 0.3, 0.45, {}),
}


def _hex(h):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def principled(name, color, metallic=0.0, roughness=0.5, alpha=1.0, emission=None, strength=0.0):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    if hasattr(m, "use_nodes"):
        try:
            m.use_nodes = True
        except Exception:
            pass
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = _hex(color) if isinstance(color, str) else color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = _hex(emission) if isinstance(emission, str) else emission
        bsdf.inputs["Emission Strength"].default_value = strength
    if alpha < 1.0:
        m.surface_render_method = "BLENDED"
    m.diffuse_color = bsdf.inputs["Base Color"].default_value  # viewport colour
    return m


def ensure_materials():
    for name, (col, met, rough, extra) in LIBRARY.items():
        if name not in bpy.data.materials:
            principled(name, col, met, rough, alpha=extra.get("alpha", 1.0))


def emit_material(name, lit_color="#ff2a1a"):
    """`M_Emit_<name>`: emission colour stored, strength 0 (dark) by default; the app drives strength.
    The colour is also written to a custom property so the app knows the lit colour."""
    m = principled(f"M_Emit_{name}", "#2a2a2a", 0.0, 0.35, emission=lit_color, strength=0.0)
    m["cirku_lit_color"] = lit_color
    return m


def textured(name, image, metallic=0.0, roughness=0.5):
    """Principled BSDF with an image as Base Color (one texture per part)."""
    m = principled(name, "#ffffff", metallic, roughness)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m
