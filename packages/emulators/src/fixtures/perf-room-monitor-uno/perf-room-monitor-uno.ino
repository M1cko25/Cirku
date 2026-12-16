// Phase 3 exit gate: PIR on D2 reacts to the walking person, DHT22 on D4 follows day/night.
#include <DHT.h>

const int PIR_PIN = 2;
const int DHT_PIN = 4;
const int LED_PIN = 13;
DHT dht(DHT_PIN, DHT22);
unsigned long lastReport = 0;
int lastMotion = -1;

void setup() {
  Serial.begin(9600);
  pinMode(PIR_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  dht.begin();
  Serial.println("Room monitor ready");
}

void loop() {
  int motion = digitalRead(PIR_PIN);
  digitalWrite(LED_PIN, motion);
  if (motion != lastMotion) {
    Serial.println(motion ? "Motion: someone is here" : "Motion: clear");
    lastMotion = motion;
  }
  if (millis() - lastReport >= 2000) {
    lastReport = millis();
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    Serial.print("Temp ");
    Serial.print(t, 1);
    Serial.print(" C  Humidity ");
    Serial.print(h, 0);
    Serial.println(" %");
  }
}
