// D9 switches a fan through a transistor / MOSFET (off for 300 ms, then on)
void setup() {
  pinMode(9, OUTPUT);
  digitalWrite(9, LOW);
  delay(300);
  digitalWrite(9, HIGH);
}

void loop() {}
