// TM1637 4-digit module: CLK=2 DIO=3
#include <TM1637Display.h>

TM1637Display display(2, 3);

void setup() {
  display.setBrightness(5);
  display.showNumberDecEx(1234, 0b01000000, true);
}

void loop() {}
