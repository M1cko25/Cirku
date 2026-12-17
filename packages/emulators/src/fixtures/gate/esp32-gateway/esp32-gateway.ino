// Cirku Phase 5 exit-gate fixture (ESP32 HAL): publishes its potentiometer (GPIO34) to
// home/esp32 every second and forwards each line an Uno sends to Serial2 (RX2) to home/uno.
// Build: node packages/esp32-hal/build.mjs esp32-gateway.ino -o ../esp32-gateway.wasm
#include <WiFi.h>
#include <PubSubClient.h>

WiFiClient net;
PubSubClient mqtt(net);
unsigned long lastPublish = 0;
String line;

void setup() {
  Serial.begin(115200);
  Serial2.begin(9600);
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) delay(100);
  mqtt.setServer("broker.cirku.local", 1883);
}

void loop() {
  if (!mqtt.connected()) {
    if (mqtt.connect("esp32-gateway")) Serial.println("mqtt connected");
    else delay(500);
    return;
  }
  mqtt.loop();
  while (Serial2.available()) {
    char c = (char)Serial2.read();
    if (c == '\n') {
      line.trim();
      if (line.length() > 0) {
        mqtt.publish("home/uno", line.c_str());
        Serial.printf("fwd %s\n", line.c_str());
      }
      line = "";
    } else {
      line += c;
    }
  }
  if (millis() - lastPublish >= 1000) {
    lastPublish = millis();
    String payload = String("{\"raw\":") + analogRead(34) + "}";
    mqtt.publish("home/esp32", payload.c_str());
  }
}
