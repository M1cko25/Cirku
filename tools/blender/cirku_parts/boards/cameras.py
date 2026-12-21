"""Camera modules (9.1, ADR-095): ESP32-CAM (OV2640, AI-Thinker style) and the Raspberry Pi Camera
Module v2 / v3 on a ribbon. Generic names and silkscreen, no logos (ADR-004).

ESP32-CAM: 40.5 x 27 mm black board, two 8-pin rows 22.86 mm apart pointing down (the same rows as the
ESP32-CAM-MB base sockets, so it seats with no offset), Wi-Fi module and antenna at -X, the OV2640
camera on a flex at +X looking along +Z, white flash LED, status LED. Origin = seating plane (the
bottom of the header spacers), like the DevKit. The `sense_lens` empty marks the lens: its +Z is the
look direction, its +Y the top of the picture; `part.json` `camera.lens` repeats it (glTF axes).

Pi cameras: 25 x 24 mm board, square sensor block with a round lens (v3: taller barrel, autofocus
ring), a 150 mm flat ribbon leaves the -X edge and ends in a plug (the CSI connector end) with the
two contacts `3V3_1` and `GND_1`. Origin = PCB underside centre; the lens looks along +Z.
"""
import os

from ..common import PITCH, MeshBuilder, make_empty, make_pin, make_root, part_collection, planar_uv
from ..materials import emit_material, textured
from ..module import SPACER, T
from ..texture2d import Layout
from .devboards import Board

WHITE = "#f4f4f0"
ESP_CAM_L, ESP_CAM_W = 40.5, 27.0
ROW_Y = 11.43
# Socket order of the AI-Thinker board (the base sockets use the same): left row seen from above.
CAM_LEFT = ["5V", "GND", "IO12", "IO13", "IO15", "IO14", "IO2", "IO4"]
CAM_RIGHT = ["3V3", "IO16", "IO0", "GND", "VCC", "U0R", "U0T", "GND"]
MOUNT_PINS = ["5V", "GND_1", "IO0", "U0R", "U0T"]


def _lens_empty(col, root, loc_mm):
    return make_empty("sense_lens", root, col, loc_mm, (0, 0, 0), size=0.003, display="SINGLE_ARROW",
                      cirku_sense="camera", axis="z")


def _gltf(v_mm):
    """Blender (x, y, z) mm to the part-local glTF metres (x, z, -y)."""
    x, y, z = v_mm
    return [round(x / 1000, 5), round(z / 1000, 5), round(-y / 1000, 5)]


def build_esp32_cam(part_id="esp32_cam", tex_dir=None):
    L, W = ESP_CAM_L, ESP_CAM_W
    b = Board(part_id, L, W, "M_PCB_Black", "ESP32-CAM", tex_dir)
    # first label is at x_start and the row runs towards -X: pass the sockets back to front
    b.row(list(reversed(CAM_LEFT)), ROW_Y, x_start=3.5 * PITCH, label_side=-1)
    b.row(list(reversed(CAM_RIGHT)), -ROW_Y, x_start=3.5 * PITCH, label_side=1)
    for (x, y) in ((-L / 2 + 2.0, 9.0), (-L / 2 + 2.0, -9.0)):
        b.silk.hole(x, y, 0.9)
    b.silk.text(-12.0, 0.0, "ESP32-CAM", 1.6)
    b.silk.text(-12.0, -2.4, "OV2640 2MP", 0.9)
    b.silk.text(L / 2 - 14.0, 8.0, "FLASH IO4", 0.8)
    b.silk.text(-L / 2 + 6.0, 4.0, "RST", 0.8)
    b.silk.text(-L / 2 + 6.0, -4.0, "IO0", 0.8)
    b.top = b.finish_silk()
    b.headers()
    mb = b.mb
    top = b.top
    # Wi-Fi module with its PCB antenna sticking out at -X, a metal shield on it
    b.rf_module(-L / 2 + 11.0, 0, 16.0, 22.0, 14.0, ["WIFI+BT", "MODULE"], antenna_toward=-1)
    # PSRAM chip, reset button, antenna connector
    mb.box_z0(-1.0, 7.0, top, 5.0, 5.0, 1.0, "M_Chip")
    b.button("rst", -L / 2 + 3.0, 4.0, (3.0, 3.4))
    mb.box_z0(L / 2 - 14.0, -7.0, top, 3.0, 3.0, 1.2, "M_Metal_Steel")
    # camera: FPC connector, flex, square sensor block, round lens barrel + glass
    cx = L / 2 - 4.5
    mb.box_z0(L / 2 - 11.0, 0, top, 3.0, 12.0, 1.4, "M_Plastic_Black")
    mb.box_z0(L / 2 - 8.0, 0, top + 0.3, 6.5, 9.0, 0.15, "M_Wire_Orange")
    mb.box_z0(cx, 0, top + 1.0, 8.5, 8.5, 3.0, "M_Plastic_Black")
    mb.cylinder((cx, 0, top + 4.0 + 1.1), 3.2, 2.2, "M_Plastic_Black", segments=24)
    mb.cylinder((cx, 0, top + 5.2 + 0.05), 2.0, 0.1, "M_Glass", segments=20)
    lens_z = top + 5.3
    # white flash LED (IO4), emissive; power LED
    b.led("l13", L / 2 - 14.0, 8.0, "#fff4d6")
    b.led("power", -L / 2 + 8.0, 10.0, "#ff3020")
    b.mb.build(b.col, b.root)
    # The Board class builds pins in `build()`; do it here without rebuilding the mesh.
    meta = _pins_from_rows(b)
    _lens_empty(b.col, b.root, (cx, 0, lens_z))
    mount = {"header": "esp32cam_mb", "voltage": 3.3, "headerPins": MOUNT_PINS, "hostPowered": True}
    info = {
        "function": "ESP32-CAM: an ESP32 with Wi-Fi, an OV2640 2 MP camera, a microSD slot and a white flash LED on a 40.5 x 27 mm board. It has no USB: plug it into the ESP32-CAM-MB base (or wire a USB-serial adapter) to upload and open Serial.",
        "package": "ESP32-CAM (AI-Thinker style), 2 x 8 pin 2.54 mm headers",
        "pinout": None,
        "notes": [
            "Camera pins are fixed on the board (GPIO0 XCLK, 5/18/19/21/35/34/39/36 data, 22 PCLK, 23 HREF, 25 VSYNC, 26/27 SCCB, 32 power-down): esp_camera_init needs exactly the AI-Thinker pin map, any other map reports error 0x105 (sensor not found). Those GPIOs are taken: only 2, 4, 12, 13, 14, 15 and 16 are free for your wiring (4 is the flash LED, 12-15 and 2 are the SD card).",
            "Mount it on the ESP32-CAM-MB base: 5V, GND_1, IO0, U0R and U0T join the base pins; power comes from the base's USB, and the base's USB serial gives upload and Serial Monitor.",
            "The sensor looks along the board's top (+Y in the 3D view). Rotate the board to aim it. `fov_deg` is the horizontal field of view; the picture size comes from the firmware (framesize, QQVGA to UXGA 1600 x 1200).",
            "Sketches use esp_camera.h (esp_camera_init, esp_camera_fb_get, esp_camera_fb_return, sensor_t set_framesize / set_quality / set_vflip), WebServer / WiFiServer for the MJPEG stream and SD_MMC for photos: see examples/esp32-cam-stream.",
        ],
    }
    del info["pinout"]
    pins = []
    for m in meta:
        m = dict(m)
        if m["id"] == "VCC":
            m["type"] = "passive"  # 3.3 V or 5 V by a solder jumper on the real board: not a source here
        pins.append(m)
    camera = {"sensor": "ov2640", "lens": {"position": _gltf((cx, 0, lens_z)), "direction": [0, 1, 0], "up": [0, 0, -1]}}
    out = dict(category="boards", name="ESP32-CAM (OV2640)", budget="small_board", pins=pins, fidelity="behavioural",
               properties={"mcu": "esp32", "family": "esp32-cam", "logic_v": 3.3, "flash_mb": 4, "wifi": True,
                           "bluetooth": True, "builtin_led": "D4", "sensor": "ov2640", "fov_deg": 55,
                           "resolution": "VGA"},
               mount=mount, info=info, camera=camera,
               description="AI-Thinker style ESP32 camera board with an OV2640 sensor.")
    return b.root, out


def _pins_from_rows(b):
    """Pin empties and metadata for the Board's rows (what Board.build() does after the mesh)."""
    from ..module import LEG_BELOW, pins as make_pins
    from .devboards import uniq

    all_ids = [i for r in b.rows for i in r[0]]
    final = uniq(all_ids)
    it = iter(final)
    meta = []
    for ids, labels, xs, y in b.rows:
        fids = [next(it) for _ in ids]
        make_pins(b.col, b.root, fids, [(x, y, -LEG_BELOW) for x in xs])
        meta += [b.pin_meta(f, lb) for f, lb in zip(fids, labels)]
    return meta


# --------------------------------------------------------------------------- Pi cameras

PC_L, PC_W = 25.0, 24.0
RIBBON_LEN = 150.0
RIBBON_W = 16.0


def _build_picam(part_id, tex_dir, v3):
    col = part_collection(part_id)
    root = make_root(part_id, col, cirku_class="sensor")
    title = "CAM MODULE 3" if v3 else "CAM MODULE 2"
    sub = "12MP AF" if v3 else "8MP"
    lay = Layout((-PC_L / 2, -PC_W / 2, PC_L / 2, PC_W / 2), background="#1f6b3a")
    for sx in (-1, 1):
        for sy in (-1, 1):
            lay.disc(sx * 10.5, sy * 10.0, 1.1, "#c9ccce")
            lay.disc(sx * 10.5, sy * 10.0, 0.7, "#101010")
    lay.text(5.0, -8.0, title, 1.1, WHITE)
    lay.text(5.0, -9.6, sub, 0.9, WHITE)
    img = lay.render(os.path.join(tex_dir, f"{part_id}_board.png"), 1024)
    textured(f"M_{part_id}_Board", img, 0.0, 0.45)
    pcb = MeshBuilder("pcb")
    pcb.box_z0(0, 0, 0, PC_L, PC_W, T, "M_PCB_Green")
    top = MeshBuilder("pcb_top")
    top.quad((0, 0, T + 0.005), (PC_L, PC_W), f"M_{part_id}_Board")
    pcb.build(col, root)
    ob = top.build(col, root)
    planar_uv(ob, rect_mm=(-PC_L / 2, -PC_W / 2, PC_L / 2, PC_W / 2))
    parts = MeshBuilder("components")
    z = T
    # sensor block (square), lens barrel + glass; v3 has the taller autofocus can
    lx = 2.0
    if v3:
        parts.box_z0(lx, 0, z, 11.5, 11.5, 3.2, "M_Metal_Steel")
        parts.box_z0(lx, 0, z + 3.2, 8.5, 8.5, 2.0, "M_Plastic_Black")
        parts.cylinder((lx, 0, z + 5.2 + 2.0), 3.6, 4.0, "M_Plastic_Black", segments=28)
        parts.cylinder((lx, 0, z + 9.2 + 0.05), 2.4, 0.1, "M_Glass", segments=24)
        lens_z = z + 9.3
    else:
        parts.box_z0(lx, 0, z, 8.5, 8.5, 2.0, "M_Plastic_Black")
        parts.cylinder((lx, 0, z + 2.0 + 1.5), 3.0, 3.0, "M_Plastic_Black", segments=24)
        parts.cylinder((lx, 0, z + 5.0 + 0.05), 1.9, 0.1, "M_Glass", segments=20)
        lens_z = z + 5.1
    # FFC connector on the -X edge, small passives, LED
    parts.box_z0(-PC_L / 2 + 2.0, 0, z, 3.0, 17.0, 1.6, "M_Plastic_Black")
    parts.box_z0(-6.0, 6.0, z, 3.0, 2.0, 0.8, "M_Chip")
    parts.box_z0(-6.0, -6.0, z, 3.0, 2.0, 0.8, "M_Ceramic_Tan")
    parts.box_z0(-8.0, 0.0, z, 2.2, 3.2, 0.8, "M_Chip")
    # the ribbon: flat strip from the connector to the plug at its far end (-X), contacts under the plug end
    rx0 = -PC_L / 2 + 1.0
    parts.box_z0(rx0 - RIBBON_LEN / 2, 0, z + 1.0, RIBBON_LEN, RIBBON_W, 0.2, "M_Wire_Orange")
    parts.box_z0(rx0 - RIBBON_LEN + 3.0, 0, z + 0.8, 6.0, RIBBON_W + 2.0, 0.6, "M_Plastic_Black")  # plug
    parts.box_z0(rx0 - RIBBON_LEN + 3.0, 0, z + 1.4, 5.0, 3.0, 0.05, "M_Metal_Gold")  # contacts stripe
    parts.build(col, root)
    plug_x = rx0 - RIBBON_LEN + 3.0
    make_pin("3V3_1", root, col, (plug_x, 3.0, z + 0.8), direction="down")
    make_pin("GND_1", root, col, (plug_x, -3.0, z + 0.8), direction="down")
    _lens_empty(col, root, (lx, 0, lens_z))
    emit_material("power", "#ff3020")
    pins = [
        {"id": "3V3_1", "label": "3V3", "type": "passive", "voltage": 3.3},
        {"id": "GND_1", "label": "GND", "type": "passive", "voltage": 0, "direction": "ground"},
    ]
    sensor = "imx708" if v3 else "imx219"
    fov = 66 if v3 else 62.2
    mount = {"header": "pi_csi", "voltage": 3.3, "headerPins": ["3V3_1", "GND_1"], "ribbon": True}
    name = "Pi Camera Module 3 (12 MP, autofocus)" if v3 else "Pi Camera Module 2 (8 MP)"
    info = {
        "function": "Raspberry Pi camera on a 15-way flat ribbon to the Pi 4 / Pi 5 camera (CSI) connector. "
                    + ("12 MP IMX708 sensor with autofocus, 66 degree horizontal field of view." if v3
                       else "8 MP IMX219 sensor, fixed focus, 62.2 degree horizontal field of view."),
        "package": "25 x 24 mm board, 150 mm ribbon (15-way, 1 mm pitch)",
        "notes": [
            "Mount it on the Pi (the ribbon, header pi_csi): it keeps its own place and does not sit on the Pi; the ribbon end is at the Pi's camera connector. Power comes from the Pi.",
            "The lens looks along the board's top (+Y in the 3D view). Aim it by rotating the part; `fov_deg` is the horizontal field of view.",
            ("picamera2 modes: 1536x864 @120, 2304x1296 @56, 4608x2592 @14." if v3
             else "picamera2 modes: 640x480 @90, 1640x1232 @40, 1920x1080 @30, 3280x2464 @15."),
            "The picamera2 / OpenCV side runs in the Pi layer (Pyodide); this part gives the lens, the field of view and the picture size.",
        ],
    }
    camera = {"sensor": sensor, "lens": {"position": _gltf((lx, 0, lens_z)), "direction": [0, 1, 0], "up": [0, 0, -1]}}
    out = dict(category="sensors", name=name, budget="small_board", pins=pins, fidelity="behavioural",
               properties={"sensor": sensor, "fov_deg": fov, "camera_mode": "1920x1080" if not v3 else "2304x1296"},
               mount=mount, info=info, camera=camera,
               description="Raspberry Pi camera module on a ribbon.")
    return root, out


def build_picam_v2(part_id="picam_v2", tex_dir=None):
    return _build_picam(part_id, tex_dir, False)


def build_picam_v3(part_id="picam_v3", tex_dir=None):
    return _build_picam(part_id, tex_dir, True)
