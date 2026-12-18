// OLED audit (ESP32 / ESP8266 HAL): the same Adafruit_SSD1306 sketch as the Uno one, on Wire (I2C).
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

void setup() {
  Serial.begin(9600);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("OLED_FAIL"));
    for (;;) {}
  }
  display.clearDisplay();
  display.fillRect(4, 4, 24, 16, SSD1306_WHITE);
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 32);
  display.println(F("CIRKU"));
  display.display();
  Serial.println(F("OLED_OK"));
}

void loop() {
  delay(100);
}
