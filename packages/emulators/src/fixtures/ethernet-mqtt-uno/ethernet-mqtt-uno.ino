// Ethernet shield MQTT publisher: static IP, PubSubClient to the built-in broker (Cirku fixture).
#include <SPI.h>
#include <Ethernet.h>
#include <PubSubClient.h>

byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0xEE};
IPAddress ip(192, 168, 1, 177);
EthernetClient eth;
PubSubClient mqtt(eth);
unsigned long last = 0;

void setup() {
  Serial.begin(9600);
  Ethernet.begin(mac, ip);
  mqtt.setServer("broker.cirku.local", 1883);
}

void loop() {
  if (!mqtt.connected()) {
    if (mqtt.connect("uno-eth")) {
      mqtt.subscribe("cirku/ethernet/cmd");
      Serial.println("mqtt up");
    } else {
      delay(500);
      return;
    }
  }
  if (millis() - last > 1000) {
    last = millis();
    mqtt.publish("cirku/ethernet/hello", "hi from uno");
  }
  mqtt.loop();
}
