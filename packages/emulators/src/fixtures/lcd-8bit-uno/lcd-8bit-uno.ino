// LiquidCrystal 8-bit: RS=12 E=11 D0..D7 = 9,8,7,6,5,4,3,2
#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 9, 8, 7, 6, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Hello, Cirku");
  lcd.setCursor(0, 1);
  lcd.print("8-bit mode");
}

void loop() {}
