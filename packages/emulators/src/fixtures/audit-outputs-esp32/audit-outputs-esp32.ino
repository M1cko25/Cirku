// Output parts audit (ESP32): digital outputs only (the HAL has no per-cycle PWM).
//   26 -> NPN -> LED, 27 -> relay -> LED, 25 -> NPN -> fan,
//   14 (enable) + 12 / 13 -> L298N -> TT gear motor.
void setup() {
  pinMode(26, OUTPUT);
  pinMode(27, OUTPUT);
  pinMode(25, OUTPUT);
  pinMode(14, OUTPUT);
  pinMode(12, OUTPUT);
  pinMode(13, OUTPUT);
  digitalWrite(26, HIGH);
  digitalWrite(27, HIGH);
  digitalWrite(25, HIGH);
  digitalWrite(14, HIGH);
  digitalWrite(12, HIGH);
  digitalWrite(13, LOW);
}

void loop() {
  delay(100);
}
