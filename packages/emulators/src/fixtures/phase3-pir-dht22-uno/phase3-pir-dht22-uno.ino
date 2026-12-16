#include <DHT.h>

#define DHT_PIN 2
#define PIR_PIN 3
#define DHT_TYPE DHT22

DHT dht(DHT_PIN, DHT_TYPE);

unsigned long lastSampleMs = 0;

void setup() {
  Serial.begin(9600);
  pinMode(PIR_PIN, INPUT);
  dht.begin();
  Serial.println(F("READY"));
}

void loop() {
  unsigned long now = millis();
  if (lastSampleMs == 0 || now - lastSampleMs >= 250) {
    lastSampleMs = now;
    int pir = digitalRead(PIR_PIN);
    // force=true allows fast virtual-time sampling in accelerated day/night tests
    float h = dht.readHumidity(true);
    float t = dht.readTemperature(false, true);
    if (!isnan(t) && !isnan(h)) {
      Serial.print(F("T="));
      Serial.print(t, 1);
      Serial.print(F(" H="));
      Serial.print(h, 1);
      Serial.print(F(" PIR="));
      Serial.println(pir);
    } else {
      Serial.print(F("DHT_ERR PIR="));
      Serial.println(pir);
    }
  }
}
