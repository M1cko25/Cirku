---
name: blender-part-asset
description: Use when making or changing the 3D model (GLB) of a Cirku part or board in Blender, by hand or through the Blender MCP server.
---
# blender-part-asset

Standard and reasons: [[3D Asset Plan]]. Part code and `part.json`: [[add-part]].
Headless build of every scripted part (generate, validate, export, thumbnail, part.json): `blender -b --factory-startup -P tools/blender/build_family.py -- all` (details in `tools/blender/README.md`). Validator and exporter live in `tools/blender/cirku_parts/validate.py` and `export.py`.

1. **Spec.** Find the part's datasheet / mechanical drawing; note real dimensions, pin list (ids must
   match `part.json`), interactive and animated parts, sensing direction. Pick the approach (A family
   script, B module, C hand-modelled board, D open CAD) from the plan's section 2.
2. **Open Blender** (Mico's PC has the Blender MCP server; check with a tiny `execute_blender_code` that
   returns `bpy.app.version_string`). Start from `tools/blender/materials.blend` so shared `M_*` materials exist.
   Units: metric, scale 1.0, metres. One collection per part named `<part-id>`.
3. **Build.**
   - Family part: run `tools/blender/cirku_parts/<family>.py` with parameters; never hand-edit the output, change the script.
   - Module: `module_pcb` + `pin_header`, then script/model the top features.
   - Board: outline from drawing, components from family scripts, silkscreen as texture, no logos.
4. **Root and origin.** Root empty `part_<id>` at the seating-plane centre; all meshes parented to it;
   apply transforms (Ctrl+A → All Transforms) on children.
5. **Pins.** One empty `pin_<pinId>` per pin at the contact point, +Z pointing where the wire leaves.
   Breadboard: corner/rail anchors + `grid` custom property instead of every hole.
6. **Controls, animation, lights, screens, sensors.** Name and set custom properties exactly as the
   table in the plan (`ctrl_`, `anim_`, `light_` + `M_Emit_*`, `screen`, `sense_`, `col_`). Origin of each
   moving mesh = its pivot. Test by rotating/moving it in Blender, then reset to rest pose.
7. **Validate** with `tools/blender/validate_part.py` (via MCP or `blender -b file.blend -P ...`):
   one root, every `part.json` pin has an empty, triangle count within budget for its class, no
   unapplied scale, no modifiers left that change topology unexpectedly, all materials PBR, textures ≤ limit.
   Fix every failure before export.
8. **Export** with `tools/blender/export_part.py`: GLB, +Y up, custom properties on, modifiers applied,
   only the part's collection → `packages/parts/src/<category>/<id>/model.glb`. Then run the repo's
   `gltf-transform` step (meshopt). Render `thumbnail.png` (512 px, three-quarter view, transparent bg).
9. **Source.** Hand-modelled parts: save `.blend` to `assets-src/<category>/<id>.blend` (Git LFS).
   Third-party geometry: add the source, author and licence to `assets/third-party/CREDITS.md`.
10. **Check in the app:** place the part, wire every pin, click controls, run a sketch that drives the
    lights/animations. Then finish [[add-part]] and log it per [[save-output-to-vault]] / [[end-session-handoff]].

Gotchas: glTF exports Blender Z-up as Y-up automatically, so don't rotate the model yourself. Custom
properties only export when "Custom Properties" is ticked. Empties export as glTF nodes with no mesh,
which is what the app reads for pins.
