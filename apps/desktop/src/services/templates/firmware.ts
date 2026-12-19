/*
 * Firmware of the three starter templates (step 7.1). One source for the project files and for the
 * prebuilt test binaries: `node tools/templates/build-fixtures.mjs` compiles these strings into
 * `packages/emulators/src/fixtures/templates/` (the headless template tests read those copies).
 */

export const SMART_ROOM_ESP32 = `// Smart room: a PIR and a light sensor decide when the lamp (relay) comes on.
// Publishes room/motion and room/light, listens to room/lamp/set (ON, OFF, AUTO).
#include <WiFi.h>
#include <PubSubClient.h>

const int PIR_PIN = 27;
const int LIGHT_PIN = 34;
const int LAMP_PIN = 26;
const int DARK_BELOW = 3000;          // analogRead value (0-4095) that counts as "dark"
const unsigned long LAMP_HOLD_MS = 5000;

WiFiClient net;
PubSubClient mqtt(net);
unsigned long lastPublish = 0;
unsigned long lastMotion = 0;
bool sawMotion = false;
bool manual = false;
bool lampOn = false;

void setLamp(bool on) {
  if (on == lampOn) return;
  lampOn = on;
  digitalWrite(LAMP_PIN, on ? HIGH : LOW);
  mqtt.publish("room/lamp", on ? "ON" : "OFF", true);
  Serial.println(on ? "lamp ON" : "lamp OFF");
}

void onMessage(char *topic, uint8_t *payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  if (msg == "AUTO") {
    manual = false;
  } else {
    manual = true;
    setLamp(msg == "ON");
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIR_PIN, INPUT);
  pinMode(LAMP_PIN, OUTPUT);
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  mqtt.setServer("broker.cirku.local", 1883);
  mqtt.setCallback(onMessage);
}

void loop() {
  if (!mqtt.connected()) {
    if (mqtt.connect("smart-room")) {
      mqtt.subscribe("room/lamp/set");
      Serial.println("mqtt connected");
    } else {
      delay(500);
    }
    return;
  }
  mqtt.loop();

  bool motion = digitalRead(PIR_PIN) == HIGH;
  if (motion) {
    lastMotion = millis();
    sawMotion = true;
  }
  int light = analogRead(LIGHT_PIN);
  bool dark = light < DARK_BELOW;
  bool recentMotion = sawMotion && millis() - lastMotion < LAMP_HOLD_MS;
  if (!manual) setLamp(dark && recentMotion);

  if (millis() - lastPublish >= 1000) {
    lastPublish = millis();
    mqtt.publish("room/motion", motion ? "1" : "0");
    String payload = String("{\\"raw\\":") + light + ",\\"dark\\":" + (dark ? 1 : 0) + "}";
    mqtt.publish("room/light", payload.c_str());
  }
}
`

export const GREENHOUSE_ESP32 = `// Greenhouse: a soil moisture sensor and a light sensor; the pump relay waters when the soil is dry.
// Publishes greenhouse/soil and greenhouse/light, listens to greenhouse/pump/set (ON, OFF, AUTO).
#include <WiFi.h>
#include <PubSubClient.h>

const int SOIL_PIN = 34;
const int LIGHT_PIN = 35;
const int PUMP_PIN = 26;
const int DRY_PCT = 30;               // water below this soil moisture
const int WET_PCT = 45;               // stop watering above this

WiFiClient net;
PubSubClient mqtt(net);
unsigned long lastPublish = 0;
bool manual = false;
bool pumpOn = false;

void setPump(bool on) {
  if (on == pumpOn) return;
  pumpOn = on;
  digitalWrite(PUMP_PIN, on ? HIGH : LOW);
  mqtt.publish("greenhouse/pump", on ? "ON" : "OFF", true);
  Serial.println(on ? "pump ON" : "pump OFF");
}

void onMessage(char *topic, uint8_t *payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  if (msg == "AUTO") {
    manual = false;
  } else {
    manual = true;
    setPump(msg == "ON");
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PUMP_PIN, OUTPUT);
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  mqtt.setServer("broker.cirku.local", 1883);
  mqtt.setCallback(onMessage);
}

void loop() {
  if (!mqtt.connected()) {
    if (mqtt.connect("greenhouse")) {
      mqtt.subscribe("greenhouse/pump/set");
      Serial.println("mqtt connected");
    } else {
      delay(500);
    }
    return;
  }
  mqtt.loop();

  // The module reads high when the soil is dry: map 0..4095 to a wetness percentage.
  int soilRaw = analogRead(SOIL_PIN);
  int soilPct = constrain(100 - soilRaw * 100 / 4095, 0, 100);
  if (!manual) {
    if (soilPct < DRY_PCT) setPump(true);
    else if (soilPct > WET_PCT) setPump(false);
  }

  if (millis() - lastPublish >= 1000) {
    lastPublish = millis();
    String soil = String("{\\"raw\\":") + soilRaw + ",\\"pct\\":" + soilPct + "}";
    mqtt.publish("greenhouse/soil", soil.c_str());
    String light = String("{\\"raw\\":") + analogRead(LIGHT_PIN) + "}";
    mqtt.publish("greenhouse/light", light.c_str());
  }
}
`

export const PARKING_UNO = `// Parking sensor (Uno): an HC-SR04 measures the distance to the car and sends one line a second
// over serial: {"cm":123}. The Pi 4 gateway reads it and talks MQTT.
const int TRIG_PIN = 9;
const int ECHO_PIN = 10;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);
  int cm = us == 0 ? 400 : (int)(us / 58UL);
  Serial.print("{\\"cm\\":");
  Serial.print(cm);
  Serial.println("}");
  delay(1000);
}
`

export const PARKING_PI = `# Parking gateway (Pi 4): reads the distance lines from the Uno on /dev/serial0, publishes them
# over MQTT and lights the "occupied" relay when a car is closer than 80 cm.
import json
import serial
import paho.mqtt.client as mqtt
from gpiozero import OutputDevice

OCCUPIED_BELOW_CM = 80

lamp = OutputDevice(17)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="parking-gateway")

def on_connect(c, userdata, flags, reason_code, properties):
    print("connected to broker:", reason_code)

client.on_connect = on_connect
client.connect("broker.cirku.local", 1883, 30)
client.loop_start()

port = serial.Serial("/dev/serial0", 9600, timeout=0.1)
occupied = None
while True:
    line = port.readline().decode().strip()
    if not line:
        continue
    try:
        cm = json.loads(line)["cm"]
    except (ValueError, KeyError):
        continue
    client.publish("parking/distance", line)
    now = cm < OCCUPIED_BELOW_CM
    if now != occupied:
        occupied = now
        lamp.on() if now else lamp.off()
        client.publish("parking/occupied", "1" if now else "0", retain=True)
        print("spot", "occupied" if now else "free", cm, "cm")
`
