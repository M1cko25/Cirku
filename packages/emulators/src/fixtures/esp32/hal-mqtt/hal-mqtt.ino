// Cirku test fixture (ESP32 HAL, step 5.2): joins Wi-Fi, connects to the built-in broker,
// publishes the potentiometer on GPIO34 every 500 ms to home/sensor and switches the LED
// (GPIO2) from home/led. Also exercises HTTPClient and Wire.
// Build: node packages/esp32-hal/build.mjs hal-mqtt.ino -o ../hal-mqtt.wasm
#include <WiFi.h>
#include <PubSubClient.h>
#include <HTTPClient.h>
#include <Wire.h>

WiFiClient net;
PubSubClient mqtt(net);
unsigned long lastPublish = 0;
int count = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) {
    delay(100);
  }
  Serial.print("wifi ");
  Serial.println(WiFi.localIP());

  HTTPClient http;
  http.begin("http://api.cirku.local/time");
  int code = http.GET();
  Serial.printf("http %d %s\n", code, http.getString().length() > 0 ? "body" : "empty");
  http.end();

  Wire.begin();
  Wire.beginTransmission(0x48);
  Wire.write(0x00);
  Serial.printf("i2c %d\n", Wire.endTransmission());

  mqtt.setServer("broker.cirku.local", 1883);
  mqtt.setCallback(onMessage);
  reconnect();
}

void loop() {
  if (!mqtt.connected()) reconnect();
  mqtt.loop();
  if (millis() - lastPublish >= 500) {
    lastPublish = millis();
    int raw = analogRead(34);
    String payload = String("{\"n\":") + count++ + ",\"raw\":" + raw + "}";
    mqtt.publish("home/sensor", payload.c_str());
  }
}

void reconnect() {
  while (!mqtt.connected()) {
    // One client id per board (several boards run this sketch in the tests).
    String id = String("esp32-") + WiFi.localIP().toString();
    if (mqtt.connect(id.c_str())) {
      Serial.println("mqtt connected");
      mqtt.subscribe("home/led");
    } else {
      Serial.printf("mqtt failed %d\n", mqtt.state());
      delay(1000);
    }
  }
}

void onMessage(char *topic, byte *payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  Serial.printf("msg %s %s\n", topic, msg.c_str());
  digitalWrite(LED_BUILTIN, msg == "on" ? HIGH : LOW);
}
