// Compiles the bundled Servo, LiquidCrystal and Stepper libraries for the Uno (offline).
#include <Servo.h>
#include <LiquidCrystal.h>
#include <Stepper.h>

Servo servo;
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
Stepper stepper(200, 6, 7, 8, 10);

void setup() {
  Serial.begin(9600);
  servo.attach(9);
  lcd.begin(16, 2);
  lcd.print("Cirku");
  stepper.setSpeed(60);
  Serial.println("READY");
}

void loop() {
  for (int a = 0; a <= 180; a += 90) {
    servo.write(a);
    Serial.print("ANGLE=");
    Serial.println(a);
    delay(500);
  }
  stepper.step(10);
}
