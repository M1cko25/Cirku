// D7 drives a relay module that switches 12 V to a solenoid lock (off for 300 ms, then on)
void setup() {
  pinMode(7, OUTPUT);
  digitalWrite(7, LOW);
  delay(300);
  digitalWrite(7, HIGH);
}

void loop() {}
