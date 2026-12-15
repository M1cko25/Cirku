"""Write tools/blender/materials.blend from cirku_parts/materials.py (the source of truth).

    blender -b --factory-startup -P tools/blender/build_materials.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402

from cirku_parts.common import reset_scene  # noqa: E402
from cirku_parts.materials import LIBRARY, ensure_materials  # noqa: E402

reset_scene()
ensure_materials()
for name in LIBRARY:
    bpy.data.materials[name].use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "materials.blend"), compress=True)
print(f"CIRKU_RESULT materials.blend with {len(LIBRARY)} materials")
