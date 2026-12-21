// LCD keypad shield on an Uno: text on the 16x2 LCD and the key ladder read on A0.
#include <LiquidCrystal.h>

LiquidCrystal lcd(8, 9, 4, 5, 6, 7);

void setup() {
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);  // backlight
  lcd.begin(16, 2);
  lcd.print("HELLO CIRKU");
}

void loop() {
  int v = analogRead(A0);
  lcd.setCursor(0, 1);
  lcd.print("A0=");
  lcd.print(v);
  lcd.print("    ");
  delay(5);
}
