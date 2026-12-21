// NodeMCU in its base board (9.13): D1 (GPIO5) is read as an input, polled every millisecond.
// The test jumpers the base's 3.3 V rail onto D1's signal pin.
const int READ_PIN = 5;

void setup() {
  pinMode(READ_PIN, INPUT);
}

void loop() {
  digitalRead(READ_PIN);
  delay(1);
}
