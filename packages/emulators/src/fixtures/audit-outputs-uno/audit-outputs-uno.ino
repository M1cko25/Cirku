// Output parts audit (Uno): every output is switched on once and left on.
//   D8 -> NPN -> LED, D7 -> relay -> LED, D9/D10/D11 PWM -> RGB LED (CC),
//   D3 -> NPN -> fan, D5 PWM + D6/D4 -> L298N -> TT gear motor.
void setup() {
  pinMode(8, OUTPUT);
  pinMode(7, OUTPUT);
  pinMode(3, OUTPUT);
  pinMode(4, OUTPUT);
  pinMode(6, OUTPUT);
  digitalWrite(8, HIGH);
  digitalWrite(7, HIGH);
  digitalWrite(3, HIGH);
  analogWrite(9, 255);
  analogWrite(10, 128);
  analogWrite(11, 0);
  analogWrite(5, 128);
  digitalWrite(6, HIGH);
  digitalWrite(4, LOW);
}

void loop() {}
