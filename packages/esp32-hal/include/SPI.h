// Cirku ESP32 HAL: SPI. There is no SPI bus in the simulation: the calls do nothing, so libraries
// that include <SPI.h> (Adafruit SSD1306 / GFX) compile and their I2C path works.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>

#define SPI_MODE0 0
#define SPI_MODE1 1
#define SPI_MODE2 2
#define SPI_MODE3 3
#ifndef MSBFIRST
#define MSBFIRST 1
#define LSBFIRST 0
#endif

enum { SPI_MSBFIRST = 1, SPI_LSBFIRST = 0 };

class SPISettings {
public:
  SPISettings(uint32_t = 1000000, uint8_t = MSBFIRST, uint8_t = SPI_MODE0) {}
};

class SPIClass {
public:
  void begin(int8_t = -1, int8_t = -1, int8_t = -1, int8_t = -1) {}
  void end() {}
  void beginTransaction(SPISettings) {}
  void endTransaction() {}
  void setBitOrder(uint8_t) {}
  void setDataMode(uint8_t) {}
  void setClockDivider(uint32_t) {}
  uint8_t transfer(uint8_t v) { return v; }
  void transfer(void *, size_t) {}
  void transferBytes(const uint8_t *, uint8_t *, uint32_t) {}
};

inline SPIClass SPI;
