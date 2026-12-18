// Output parts audit (Pico): digital outputs on GP10..GP15 (the emulator has no PWM events).
//   GP10 -> NPN -> LED, GP11 -> relay -> LED, GP12 -> NPN -> fan,
//   GP13 (enable) + GP14 / GP15 -> L298N -> TT gear motor.
void setup() {
  for (int p = 10; p <= 15; p++) pinMode(p, OUTPUT);
  digitalWrite(10, HIGH);
  digitalWrite(11, HIGH);
  digitalWrite(12, HIGH);
  digitalWrite(13, HIGH);
  digitalWrite(14, HIGH);
  digitalWrite(15, LOW);
}

void loop() {
  delay(100);
}
