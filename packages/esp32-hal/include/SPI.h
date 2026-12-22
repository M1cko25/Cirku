// Cirku ESP32 HAL: SPI master on the simulated board. Bytes go to the part whose chip select the
// sketch holds LOW, if its SCK, MISO and MOSI are wired to this bus's pins.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>
#include "cirku_host.h"

#define SPI_MODE0 0
#define SPI_MODE1 1
#define SPI_MODE2 2
#define SPI_MODE3 3
#ifndef MSBFIRST
#define MSBFIRST 1
#define LSBFIRST 0
#endif

enum { SPI_MSBFIRST = 1, SPI_LSBFIRST = 0 };

#ifndef CIRKU_ESP8266
#define FSPI 1
#define HSPI 2
#define VSPI 3
#endif

class SPISettings {
public:
  SPISettings(uint32_t = 1000000, uint8_t = MSBFIRST, uint8_t = SPI_MODE0) {}
};

class SPIClass {
public:
#ifdef CIRKU_ESP8266
  SPIClass() : sck_(14), miso_(12), mosi_(13) {}
  void begin() {}
  // The other pin set of the ESP8266 (6, 7, 8) belongs to the flash chip.
  bool pins(int8_t sck, int8_t miso, int8_t mosi, int8_t) {
    return sck == 14 && miso == 12 && mosi == 13;
  }
#else
  SPIClass(uint8_t bus = VSPI) : sck_(18), miso_(19), mosi_(23) {
    if (bus == HSPI) {
      sck_ = 14;
      miso_ = 12;
      mosi_ = 13;
    }
  }
  bool begin(int8_t sck = -1, int8_t miso = -1, int8_t mosi = -1, int8_t = -1) {
    if (sck >= 0) sck_ = sck;
    if (miso >= 0) miso_ = miso;
    if (mosi >= 0) mosi_ = mosi;
    return true;
  }
#endif
  void end() {}
  void setHwCs(bool) {}
  void setFrequency(uint32_t) {}
  void beginTransaction(SPISettings) {}
  void endTransaction() {}
  void setBitOrder(uint8_t) {}
  void setDataMode(uint8_t) {}
  void setClockDivider(uint32_t) {}
  uint8_t transfer(uint8_t v) {
    uint8_t r = 0xff;
    cirku_spi(sck_, miso_, mosi_, &v, &r, 1);
    return r;
  }
  uint16_t transfer16(uint16_t v) {
    uint8_t w[2] = {(uint8_t)(v >> 8), (uint8_t)v}, r[2] = {0xff, 0xff};
    cirku_spi(sck_, miso_, mosi_, w, r, 2);
    return (uint16_t)((r[0] << 8) | r[1]);
  }
  void transfer(void *data, size_t len) {
    cirku_spi(sck_, miso_, mosi_, (const uint8_t *)data, (uint8_t *)data, (int32_t)len);
  }
  void transferBytes(const uint8_t *data, uint8_t *out, uint32_t len) {
    cirku_spi(sck_, miso_, mosi_, data, out, (int32_t)len);
  }
  void write(uint8_t v) { transfer(v); }
  void write16(uint16_t v) { transfer16(v); }
  void writeBytes(const uint8_t *data, uint32_t len) {
    cirku_spi(sck_, miso_, mosi_, data, nullptr, (int32_t)len);
  }

private:
  int8_t sck_, miso_, mosi_;
};

inline SPIClass SPI;
