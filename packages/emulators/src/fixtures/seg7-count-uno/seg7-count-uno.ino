// 1-digit 7-segment, segments a..g,dp on D2..D9 (each through a resistor), counts 0..9 every 100 ms
const uint8_t DIGITS[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};

void setup() {
  for (uint8_t pin = 2; pin <= 9; pin++) pinMode(pin, OUTPUT);
}

void loop() {
  for (uint8_t d = 0; d < 10; d++) {
    for (uint8_t bit = 0; bit < 8; bit++) {
      digitalWrite(2 + bit, (DIGITS[d] >> bit) & 1);
    }
    delay(100);
  }
}
