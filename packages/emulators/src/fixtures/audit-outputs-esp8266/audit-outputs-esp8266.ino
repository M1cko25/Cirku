// Output parts audit (NodeMCU ESP8266): same circuit as the ESP32 one on D1, D2, D5, D6, D7, D0.
//   D1 -> NPN -> LED, D2 -> relay -> LED, D5 -> NPN -> fan,
//   D0 (enable) + D6 / D7 -> L298N -> TT gear motor.
void setup() {
  pinMode(D1, OUTPUT);
  pinMode(D2, OUTPUT);
  pinMode(D5, OUTPUT);
  pinMode(D0, OUTPUT);
  pinMode(D6, OUTPUT);
  pinMode(D7, OUTPUT);
  digitalWrite(D1, HIGH);
  digitalWrite(D2, HIGH);
  digitalWrite(D5, HIGH);
  digitalWrite(D0, HIGH);
  digitalWrite(D6, HIGH);
  digitalWrite(D7, LOW);
}

void loop() {
  delay(100);
}
