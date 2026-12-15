"""Jumper wire end pieces (instanced by the app; the wire itself is a TubeGeometry made in three.js).

Origin = the point that sits on a `pin_` empty: for a male end and a bent lead, the hole top on the
breadboard / header (pin goes down into it); for a female end, the tip of the header pin it slides over.
`mount_wire` = where the generated wire tube starts; its +Z is the direction the wire leaves.
These are assets, not palette parts, so they get no part.json.
"""
from .common import MeshBuilder, make_empty, make_root, part_collection


def build(part_id="wire_end_male", kind="male"):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="wire_end")
    mb = MeshBuilder("body")
    if kind == "male":
        mb.box_z0(0, 0, -6.0, 0.64, 0.64, 7.0, "M_Metal_Gold")       # pin into the hole
        mb.box_z0(0, 0, 0.0, 2.5, 2.5, 13.0, "M_Plastic_Black")      # housing
        mb.box_z0(0, 0, 13.0, 1.9, 1.9, 1.5, "M_Plastic_Black")      # strain relief
        top = 14.5
    elif kind == "female":
        mb.box_z0(0, 0, -6.0, 2.5, 2.5, 13.0, "M_Plastic_Black")     # slides 6 mm over the header pin
        mb.quad((0, 0, -6.01), (1.0, 1.0), "M_Hole")
        mb.box_z0(0, 0, 7.0, 1.9, 1.9, 1.5, "M_Plastic_Black")
        top = 8.5
    else:  # bent bare lead of a pre-cut jumper: goes into the hole, wire tube starts 1 mm above
        mb.cylinder((0, 0, -2.5), 0.3, 7.0, "M_Metal_Tin", segments=6)
        top = 1.0
    mb.build(col, root)
    make_empty("mount_wire", root, col, (0, 0, top))
    names = {"male": "Jumper end (male Dupont)", "female": "Jumper end (female Dupont)", "lead": "Jumper end (bent lead)"}
    return root, dict(category="wiring", name=names[kind], budget="passive", pins=[], fidelity="logic-level",
                      asset_only=True)
