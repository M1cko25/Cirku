// 74HC595 on an Uno: send one byte with shiftOut, then pulse the latch (RCLK).
const int dataPin = 2;   // SER
const int clockPin = 3;  // SRCLK
const int latchPin = 4;  // RCLK

void setup() {
  pinMode(dataPin, OUTPUT);
  pinMode(clockPin, OUTPUT);
  pinMode(latchPin, OUTPUT);
  digitalWrite(latchPin, LOW);
  shiftOut(dataPin, clockPin, MSBFIRST, 0b10110010);
  digitalWrite(latchPin, HIGH);
  digitalWrite(latchPin, LOW);
}

void loop() {}
