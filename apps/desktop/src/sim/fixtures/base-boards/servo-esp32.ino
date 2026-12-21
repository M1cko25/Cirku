// ESP32 DevKit in the 38-pin base board (9.13 exit gate): a servo on GPIO4 (the D4 G-V-S header).
// The HAL has no hardware timers, so the 50 Hz pulse train is made in loop(): 2000 us high, then
// the rest of the 20 ms frame, about 142 degrees on an SG90.
const int SERVO_PIN = 4;

void setup() {
  pinMode(SERVO_PIN, OUTPUT);
}

void loop() {
  digitalWrite(SERVO_PIN, HIGH);
  delayMicroseconds(2000);
  digitalWrite(SERVO_PIN, LOW);
  delay(18);
}
