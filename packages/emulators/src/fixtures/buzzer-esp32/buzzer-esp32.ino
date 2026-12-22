// Buzzers on an ESP32, every way a sketch makes a sound:
//   25, 26 -> tone() (two at once, 26 ends by itself), 27 -> LEDC by channel (core 2.x),
//   14 -> LEDC by pin (core 3.x), 13 -> digitalWrite for an active buzzer.
void setup() {
  pinMode(25, OUTPUT);
  pinMode(26, OUTPUT);
  pinMode(13, OUTPUT);
  tone(25, 262);
  tone(26, 330, 150);
  ledcSetup(0, 1000, 8);
  ledcAttachPin(27, 0);
  ledcWriteTone(0, 880);
  ledcAttach(14, 1500, 8);
  ledcWrite(14, 128);
  digitalWrite(13, HIGH);
  delay(300);
  tone(25, 392); // the next note, with no gap
  delay(300);
  noTone(25);
  ledcWriteTone(0, 0);
  ledcDetach(14);
  digitalWrite(13, LOW);
}

void loop() { delay(100); }
