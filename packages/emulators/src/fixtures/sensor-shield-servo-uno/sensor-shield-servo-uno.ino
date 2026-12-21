// A servo on the D9 G-V-S header of a sensor shield: sweep to 150 degrees.
#include <Servo.h>

Servo servo;

void setup() {
  servo.attach(9);
  servo.write(150);
}

void loop() {}
