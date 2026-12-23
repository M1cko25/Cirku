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

export const PLANT_MONITOR_ESP32 = `// Plant monitor (real API): posts soil moisture, temperature and humidity to YOUR server and
// turns the pump on when your app says so. Phase 8 real-internet bridge.
//
// 1. Run the sample server from the docs: node plant-server.mjs (it listens on localhost:3000).
// 2. Network panel: turn on "Send to the real internet". Allow localhost:3000 when asked.
// 3. Run. Open http://localhost:3000 in your browser and press "Water now".
#include <WiFi.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <DHT.h>

const char *API_URL = "http://localhost:3000";  // your API (https:// works too)
const char *MQTT_HOST = "";                     // optional public broker, e.g. "broker.hivemq.com"
const char *PLANT_ID = "plant-1";

const int SOIL_PIN = 34;
const int DHT_PIN = 4;
const int PUMP_PIN = 26;
const int DRY_PCT = 30;   // "auto" waters below this
const int WET_PCT = 60;   // and stops above this

DHT dht(DHT_PIN, DHT22);
WiFiClient net;
PubSubClient mqtt(net);
String mode = "auto";     // "on", "off" or "auto", set by your app
bool pumpOn = false;
unsigned long lastPost = 0;

void setPump(bool on) {
  if (on == pumpOn) return;
  pumpOn = on;
  digitalWrite(PUMP_PIN, on ? HIGH : LOW);
  Serial.println(on ? "pump ON" : "pump OFF");
}

void applyCommand(const String &cmd) {
  if (cmd == "on" || cmd == "off" || cmd == "auto") {
    if (cmd != mode) Serial.println("command: " + cmd);
    mode = cmd;
  }
}

void onMessage(char *topic, uint8_t *payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  applyCommand(msg);
}

void setup() {
  Serial.begin(115200);
  pinMode(PUMP_PIN, OUTPUT);
  dht.begin();
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.println("wifi connected");
  if (strlen(MQTT_HOST) > 0) {
    mqtt.setServer(MQTT_HOST, 1883);
    mqtt.setCallback(onMessage);
  }
}

void loop() {
  if (strlen(MQTT_HOST) > 0) {
    if (!mqtt.connected()) {
      String id = String("cirku-") + PLANT_ID;
      if (mqtt.connect(id.c_str())) {
        mqtt.subscribe((String("cirku/plant/") + PLANT_ID + "/pump").c_str());
      }
    }
    mqtt.loop();
  }

  int soilRaw = analogRead(SOIL_PIN);
  int soil = constrain(100 - soilRaw * 100 / 4095, 0, 100);
  if (mode == "on") setPump(true);
  else if (mode == "off") setPump(false);
  else if (soil < DRY_PCT) setPump(true);
  else if (soil > WET_PCT) setPump(false);

  if (millis() - lastPost < 2000) {
    delay(20);
    return;
  }
  lastPost = millis();
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  String json = String("{\\"id\\":\\"") + PLANT_ID + "\\",\\"soil\\":" + soil +
                ",\\"temperature\\":" + (isnan(t) ? String("null") : String(t, 1)) +
                ",\\"humidity\\":" + (isnan(h) ? String("null") : String(h, 1)) +
                ",\\"pump\\":" + (pumpOn ? "true" : "false") + "}";

  HTTPClient http;
  http.begin(String(API_URL) + "/api/readings");
  http.addHeader("Content-Type", "application/json");
  int status = http.POST(json);
  if (status > 0) {
    String body = http.getString();
    Serial.println(String("POST ") + status + " " + body);
    int at = body.indexOf("\\"pump\\":\\"");
    if (at >= 0) applyCommand(body.substring(at + 8, body.indexOf('"', at + 8)));
  } else {
    Serial.println(String("POST failed: ") + http.errorToString(status));
  }
  http.end();

  if (mqtt.connected()) {
    String base = String("cirku/plant/") + PLANT_ID;
    mqtt.publish((base + "/soil").c_str(), String(soil).c_str());
    if (!isnan(t)) mqtt.publish((base + "/temperature").c_str(), String(t, 1).c_str());
  }
}
`

export const FIRE_ALARM_UNO = `// Fire alarm (Uno): a flame sensor and an MQ-2 smoke sensor.
// Smoke alone sounds the buzzer. A flame also starts the pump, which runs on for a few seconds
// after the flame is gone.
const int FLAME_PIN = 2;    // DO of the flame sensor, HIGH = flame
const int SMOKE_PIN = A0;   // AO of the MQ-2
const int BUZZER_PIN = 8;
const int PUMP_PIN = 7;     // relay
const int SMOKE_ABOVE = 200;             // analogRead value (0-1023) that counts as smoke
const unsigned long PUMP_HOLD_MS = 5000;

unsigned long lastFlame = 0;
bool sawFlame = false;
int lastState = -1;

void setup() {
  Serial.begin(9600);
  pinMode(FLAME_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(PUMP_PIN, OUTPUT);
}

void loop() {
  unsigned long now = millis();
  bool flame = digitalRead(FLAME_PIN) == HIGH;
  int level = analogRead(SMOKE_PIN);
  bool smoke = level > SMOKE_ABOVE;
  if (flame) {
    lastFlame = now;
    sawFlame = true;
  }
  bool pump = sawFlame && now - lastFlame < PUMP_HOLD_MS;
  digitalWrite(PUMP_PIN, pump ? HIGH : LOW);

  // Fast beeps for a flame, slow ones for smoke.
  unsigned long beat = flame ? 200 : 600;
  digitalWrite(BUZZER_PIN, (flame || smoke) && (now / beat) % 2 == 0 ? HIGH : LOW);

  int state = (flame ? 1 : 0) + (smoke ? 2 : 0) + (pump ? 4 : 0);
  if (state != lastState) {
    lastState = state;
    Serial.print(flame ? "FLAME " : "no flame ");
    Serial.print(smoke ? "SMOKE " : "no smoke ");
    Serial.print(level);
    Serial.println(pump ? " pump ON" : " pump OFF");
  }
  delay(20);
}
`
