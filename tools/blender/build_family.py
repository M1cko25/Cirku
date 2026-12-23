"""Build, validate and export Cirku part models headless.

    blender -b --factory-startup -P tools/blender/build_family.py -- all
    blender -b --factory-startup -P tools/blender/build_family.py -- led_5mm resistor --no-thumb
    blender -b --factory-startup -P tools/blender/build_family.py -- --list

For each part: generate -> validate (asset standard) -> save source .blend -> export GLB ->
render thumbnail.png (512 px) -> write/refresh part.json. Exits with code 1 if any part fails validation.
"""
import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

import bpy  # noqa: E402

from cirku_parts import axial_lead, breadboard, capacitor, pot, radial_led, tact_switch, to_package, wire_end  # noqa: E402,E501
from cirku_parts import actuators, displays, sensors  # noqa: E402
from cirku_parts import char_displays, inputs, motors, power, sensors_more  # noqa: E402
from cirku_parts import bases, dip, hats, network, shields, water  # noqa: E402
from cirku_parts.boards import cameras, devboards, mega, pi, uno  # noqa: E402
from cirku_parts.common import reset_scene  # noqa: E402
from cirku_parts.export import export_glb, render_thumbnail  # noqa: E402
from cirku_parts.materials import ensure_materials  # noqa: E402
from cirku_parts.validate import validate  # noqa: E402

TEX = os.path.join(REPO, "assets-src", "textures")

# part id -> (builder, kwargs). A new variant is one line here.
REGISTRY = {
    "led_5mm": (radial_led.build, dict(size="5mm")),
    "led_3mm": (radial_led.build, dict(size="3mm")),
    "resistor": (axial_lead.build, dict(kind="resistor_quarter_w")),
    "button_6x6": (tact_switch.build, dict(kind="6x6")),
    "button_12x12": (tact_switch.build, dict(kind="12x12")),
    "breadboard_830": (breadboard.build, dict(kind="830", tex_dir=TEX)),
    "breadboard_400": (breadboard.build, dict(kind="400", tex_dir=TEX)),
    "breadboard_170": (breadboard.build, dict(kind="170", tex_dir=TEX)),
    "uno": (uno.build, dict(tex_dir=TEX)),
    # wave 1
    "pot_rotary_10k": (pot.build_rotary, dict(tex_dir=TEX)),
    "pot_trimmer_10k": (pot.build_trimmer, dict(tex_dir=TEX)),
    "rgb_led_cc": (radial_led.build_rgb, dict(common="cathode")),
    "rgb_led_ca": (radial_led.build_rgb, dict(common="anode")),
    "diode_1n4007": (axial_lead.build_diode, dict(kind="1n4007")),
    "diode_1n4148": (axial_lead.build_diode, dict(kind="1n4148")),
    "zener_5v1": (axial_lead.build_diode, dict(kind="zener_5v1")),
    "npn_2n2222": (to_package.build, dict(tex_dir=TEX)),
    "pnp_2n2907": (to_package.build, dict(tex_dir=TEX)),
    "tip120": (to_package.build, dict(tex_dir=TEX)),
    "mosfet_irlz44n": (to_package.build, dict(tex_dir=TEX)),
    "regulator_7805": (to_package.build, dict(tex_dir=TEX)),
    "cap_ceramic_100nf": (capacitor.build_ceramic, dict(code="104", tex_dir=TEX)),
    "cap_elec_10uf": (capacitor.build_electrolytic, dict(size="10uf", tex_dir=TEX)),
    "cap_elec_100uf": (capacitor.build_electrolytic, dict(size="100uf", tex_dir=TEX)),
    "cap_elec_1000uf": (capacitor.build_electrolytic, dict(size="1000uf", tex_dir=TEX)),
    "wire_end_male": (wire_end.build, dict(kind="male")),
    "wire_end_female": (wire_end.build, dict(kind="female")),
    "wire_end_lead": (wire_end.build, dict(kind="lead")),
    # wave 2
    "dht11": (sensors.build_dht, dict(tex_dir=TEX)),
    "dht22": (sensors.build_dht, dict(tex_dir=TEX)),
    "ldr": (sensors.build_ldr, dict(tex_dir=TEX)),
    "ldr_module": (sensors.build_ldr_module, dict(tex_dir=TEX)),
    "pir_hcsr501": (sensors.build_pir, dict(tex_dir=TEX)),
    "ultrasonic_hcsr04": (sensors.build_ultrasonic, dict(tex_dir=TEX)),
    "soil_probe": (sensors.build_soil_probe, dict(tex_dir=TEX)),
    "soil_module": (sensors.build_soil_module, dict(tex_dir=TEX)),
    "relay_1ch": (actuators.build_relay, dict(tex_dir=TEX)),
    "servo_sg90": (actuators.build_servo, dict(tex_dir=TEX)),
    "buzzer_active": (actuators.build_buzzer, dict(active=True, tex_dir=TEX)),
    "buzzer_passive": (actuators.build_buzzer, dict(active=False, tex_dir=TEX)),
    "pump_mini": (actuators.build_pump, dict(tex_dir=TEX)),
    "fan_5v_40mm": (actuators.build_fan, dict(tex_dir=TEX)),
    "oled_096_i2c": (displays.build_oled, dict(tex_dir=TEX)),
    "neopixel_single": (displays.build_neopixel_single, dict(tex_dir=TEX)),
    "neopixel_stick_8": (displays.build_neopixel_stick, dict(tex_dir=TEX)),
    "neopixel_ring_16": (displays.build_neopixel_ring, dict(tex_dir=TEX)),
    "neopixel_strip_8": (displays.build_neopixel_strip, dict(tex_dir=TEX)),
    # wave 3
    "esp32_devkit_v1": (devboards.build_esp32_devkit, dict(tex_dir=TEX)),
    "esp8266_nodemcu": (devboards.build_esp8266_dev, dict(tex_dir=TEX)),
    "esp01": (devboards.build_esp01, dict(tex_dir=TEX)),
    "pico": (devboards.build_pico, dict(wireless=False, tex_dir=TEX)),
    "pico_w": (devboards.build_pico, dict(wireless=True, tex_dir=TEX)),
    "nano": (devboards.build_nano, dict(tex_dir=TEX)),
    "pro_mini": (devboards.build_pro_mini, dict(tex_dir=TEX)),
    "mega2560": (mega.build, dict(tex_dir=TEX)),
    # wave 4
    "lcd_1602": (char_displays.build_lcd, dict(tex_dir=TEX)),
    "lcd_1602_i2c": (char_displays.build_lcd_i2c, dict(tex_dir=TEX)),
    "seg7_1digit": (char_displays.build_seg7_1digit, dict(tex_dir=TEX)),
    "seg7_4digit_tm1637": (char_displays.build_seg7_tm1637, dict(tex_dir=TEX)),
    "keypad_4x4": (inputs.build_keypad, dict(tex_dir=TEX)),
    "touch_ttp223": (inputs.build_ttp223, dict(tex_dir=TEX)),
    "switch_slide": (inputs.build_slide_switch, dict(tex_dir=TEX)),
    "switch_toggle": (inputs.build_toggle_switch, dict(tex_dir=TEX)),
    "dip_switch_4": (inputs.build_dip_switch, dict(tex_dir=TEX)),
    "ir_remote_21": (inputs.build_ir_remote, dict(tex_dir=TEX)),
    "rfid_rc522": (sensors_more.build_rc522, dict(tex_dir=TEX)),
    "rfid_card": (sensors_more.build_rfid_card, dict(tex_dir=TEX)),
    "rfid_tag": (sensors_more.build_rfid_tag, dict(tex_dir=TEX)),
    "ir_obstacle": (sensors_more.build_ir_obstacle, dict(tex_dir=TEX)),
    "ir_receiver_vs1838b": (sensors_more.build_ir_receiver, dict(tex_dir=TEX)),
    "mq135": (sensors_more.build_mq135, dict(tex_dir=TEX)),
    "motor_130": (motors.build_motor_130, dict(tex_dir=TEX)),
    "tt_motor": (motors.build_tt_motor, dict(tex_dir=TEX)),
    "l298n": (motors.build_l298n, dict(tex_dir=TEX)),
    "solenoid_lock_12v": (motors.build_solenoid_lock, dict(tex_dir=TEX)),
    "psu_mb102": (power.build_mb102, dict(tex_dir=TEX)),
    "buck_lm2596": (power.build_lm2596, dict(tex_dir=TEX)),
    "battery_9v": (power.build_battery_9v, dict(tex_dir=TEX)),
    "battery_aa_2x": (power.build_aa_holder, dict(tex_dir=TEX)),
    "battery_18650": (power.build_18650_holder, dict(tex_dir=TEX)),
    # step 3.11
    "bench_psu": (power.build_bench_psu, dict(tex_dir=TEX)),
    # wave 5
    "pi4b": (pi.build_pi4, dict(tex_dir=TEX)),
    "pi5": (pi.build_pi5, dict(tex_dir=TEX)),
    # phase 5 props
    "wifi_router": (network.build_router, dict(tex_dir=TEX)),
    # phase 9: logic ICs (DIP-14 / DIP-16)
    "ic_74hc00": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc02": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc04": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc08": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc14": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc32": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc86": (dip.build, dict(tex_dir=TEX)),
    "ic_74hc595": (dip.build, dict(tex_dir=TEX)),
    # phase 9: Arduino shields (9.11)
    "shield_sensor_v5": (shields.build_sensor_shield, dict(tex_dir=TEX)),
    "shield_proto": (shields.build_proto_shield, dict(tex_dir=TEX)),
    "shield_lcd_keypad": (shields.build_lcd_keypad_shield, dict(tex_dir=TEX)),
    "shield_motor_l293d": (shields.build_motor_shield, dict(tex_dir=TEX)),
    "shield_relay_4ch": (shields.build_relay_shield, dict(tex_dir=TEX)),
    # phase 9: Ethernet shield (9.12)
    "shield_ethernet": (shields.build_ethernet_shield, dict(tex_dir=TEX)),
    # phase 9: ESP32 / NodeMCU base boards (9.13)
    "base_esp32_38": (bases.build_esp32_base, dict(tex_dir=TEX)),
    "base_nodemcu": (bases.build_nodemcu_base, dict(tex_dir=TEX)),
    "base_esp32cam_mb": (bases.build_esp32cam_mb, dict(tex_dir=TEX)),
    # phase 9: Raspberry Pi HATs and the GPIO breakout (9.14)
    "hat_sense": (hats.build_sense_hat, dict(tex_dir=TEX)),
    "hat_relay_3ch": (hats.build_relay_hat, dict(tex_dir=TEX)),
    "hat_motor_pca9685": (hats.build_motor_hat, dict(tex_dir=TEX)),
    "hat_gpio_breakout": (hats.build_gpio_breakout, dict(tex_dir=TEX)),
    # phase 9: cameras (9.1)
    "esp32_cam": (cameras.build_esp32_cam, dict(tex_dir=TEX)),
    "picam_v2": (cameras.build_picam_v2, dict(tex_dir=TEX)),
    "picam_v3": (cameras.build_picam_v3, dict(tex_dir=TEX)),
    # v1.0.6: water (ADR-104)
    "water_level_sensor": (water.build_level, dict(tex_dir=TEX)),
    "float_switch": (water.build_float, dict(tex_dir=TEX)),
    "rain_sensor": (water.build_rain, dict(tex_dir=TEX)),
    "water_valve_12v": (water.build_valve, dict(tex_dir=TEX)),
    "water_flow_sensor": (water.build_flow, dict(tex_dir=TEX)),
    "turbidity_sensor": (water.build_turbidity, dict(tex_dir=TEX)),
    "salinity_sensor": (water.build_salinity, dict(tex_dir=TEX)),
    # v1.0.8: fire and smoke (ADR-106)
    "mq2": (sensors_more.build_mq2, dict(tex_dir=TEX)),
    "flame_sensor": (sensors_more.build_flame, dict(tex_dir=TEX)),
}


def write_part_json(path, part_id, meta):
    data = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    data.setdefault("id", part_id)
    data.setdefault("name", meta["name"])
    data.setdefault("category", meta["category"])
    data.setdefault("fidelity", meta["fidelity"])
    props = data.setdefault("properties", {})
    for k, v in meta.get("properties", {}).items():
        props.setdefault(k, v)
    if meta.get("description"):
        data.setdefault("description", meta["description"])
    if meta.get("info"):
        data["info"] = meta["info"]  # generated together with the pin table
    if meta.get("mount"):
        data["mount"] = meta["mount"]  # generated together with the pin table (expansion boards)
    if meta.get("camera"):
        data["camera"] = meta["camera"]  # sensor + lens pose (camera modules, 9.1)
    if meta.get("connectivity"):
        data["connectivity"] = meta["connectivity"]
    data["pins"] = meta["pins"]  # generated: pin ids must match the model
    data["model"] = "model.glb"
    data["thumbnail"] = "thumbnail.png"
    data.setdefault("symbol", meta.get("symbol", "symbol.svg"))  # props without a schematic symbol pass None
    data.setdefault("datasheet", None)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")


def build_one(part_id, thumbs=True, lit_preview=None):
    fn, kwargs = REGISTRY[part_id]
    reset_scene()
    ensure_materials()
    root, meta = fn(part_id=part_id, **kwargs)
    bpy.context.view_layer.update()
    expected = meta.get("expected_pins") or [p["id"] for p in meta["pins"]]
    report = validate(root, meta["budget"], expected)
    cat = meta["category"]
    out_dir = os.path.join(REPO, "packages", "parts", "src", cat, part_id)
    blend = os.path.join(REPO, "assets-src", cat, f"{part_id}.blend")
    os.makedirs(os.path.dirname(blend), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    if report["ok"]:
        report["glb_bytes"] = export_glb(root, os.path.join(out_dir, "model.glb"))
        if not meta.get("asset_only"):
            write_part_json(os.path.join(out_dir, "part.json"), part_id, meta)
        if thumbs:
            render_thumbnail(root, os.path.join(out_dir, "thumbnail.png"))
            if lit_preview:
                render_thumbnail(root, os.path.join(lit_preview, f"{part_id}_lit.png"), size=768, lit=True)
    report["blend"] = os.path.relpath(blend, REPO)
    report["out"] = os.path.relpath(out_dir, REPO)
    return report


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "--list" in argv:
        print("\n".join(REGISTRY))
        return 0
    thumbs = "--no-thumb" not in argv
    lit = None
    if "--lit-preview" in argv:
        lit = argv[argv.index("--lit-preview") + 1]
        argv.remove(lit)
    ids = [a for a in argv if not a.startswith("--")]
    if not ids or ids == ["all"]:
        ids = list(REGISTRY)
    results, failed = [], False
    for pid in ids:
        try:
            r = build_one(pid, thumbs, lit)
        except Exception:
            r = {"part": pid, "ok": False, "errors": [traceback.format_exc()]}
        failed |= not r["ok"]
        results.append(r)
        print("CIRKU_RESULT " + json.dumps(r), flush=True)
    report_path = os.path.join(REPO, "assets-src", "build_report.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    return 1 if failed else 0


if __name__ == "__main__":
    code = main()
    sys.exit(code)
