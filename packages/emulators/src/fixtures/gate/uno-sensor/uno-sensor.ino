// Cirku Phase 5 exit-gate fixture (Uno): sends a JSON reading of A0 over Serial (TX = D1)
// every 700 ms; the ESP32 gateway forwards it to MQTT.
int n = 0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int a0 = analogRead(A0);
  Serial.print("{\"n\":");
  Serial.print(n++);
  Serial.print(",\"a0\":");
  Serial.print(a0);
  Serial.println("}");
  delay(700);
}
