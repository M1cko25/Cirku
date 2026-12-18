// NeoPixel ring audit (Pico, GP6): 16 pixels in a red -> green -> blue ramp.
#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel ring(16, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  ring.begin();
  ring.setBrightness(255);
  for (int i = 0; i < 16; i++) {
    ring.setPixelColor(i, ring.Color(255 - i * 16, i * 16, i == 15 ? 255 : 0));
  }
  ring.show();
}

void loop() {}
