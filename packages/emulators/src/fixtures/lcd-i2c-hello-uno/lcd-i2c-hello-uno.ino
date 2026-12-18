// LiquidCrystal_I2C at 0x27 over the Uno's hardware I2C (A4 = SDA, A5 = SCL)
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("Hello, Cirku");
  lcd.setCursor(0, 1);
  lcd.print("I2C backpack");
}

void loop() {}
