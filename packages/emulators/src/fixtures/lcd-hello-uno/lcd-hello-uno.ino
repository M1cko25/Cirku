// LiquidCrystal 4-bit: RS=12 E=11 D4=5 D5=4 D6=3 D7=2
#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Hello, Cirku");
  lcd.setCursor(0, 1);
  lcd.print("4-bit mode");
  uint8_t heart[8] = {0x00, 0x0A, 0x1F, 0x1F, 0x0E, 0x04, 0x00, 0x00};
  lcd.createChar(0, heart);
  lcd.setCursor(15, 1);
  lcd.write((uint8_t)0);
}

void loop() {}
