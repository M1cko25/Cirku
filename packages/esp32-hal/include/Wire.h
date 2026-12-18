// Cirku ESP32 HAL: Wire (I2C master on GPIO21 SDA / GPIO22 SCL) to the simulated I2C parts.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>

#ifndef I2C_BUFFER_LENGTH
#define I2C_BUFFER_LENGTH 128
#endif

class TwoWire : public Stream {
public:
  bool begin(int sda = -1, int scl = -1, uint32_t frequency = 0) { return true; }
  void end() {}
  void setClock(uint32_t) {}
  void beginTransmission(uint8_t address) {
    addr_ = address;
    txLen_ = 0;
  }
  void beginTransmission(int address) { beginTransmission((uint8_t)address); }
  uint8_t endTransmission(bool sendStop = true);
  uint8_t requestFrom(uint8_t address, uint8_t quantity, bool sendStop = true);
  uint8_t requestFrom(int address, int quantity) {
    return requestFrom((uint8_t)address, (uint8_t)quantity, true);
  }
  size_t write(uint8_t b) override {
    if (txLen_ >= sizeof(tx_)) return 0;
    tx_[txLen_++] = b;
    return 1;
  }
  size_t write(const uint8_t *buf, size_t n) override {
    size_t out = 0;
    while (n--) out += write(*buf++);
    return out;
  }
  using Print::write;
  int available() override { return (int)(rxLen_ - rxPos_); }
  int read() override { return rxPos_ < rxLen_ ? rx_[rxPos_++] : -1; }
  int peek() override { return rxPos_ < rxLen_ ? rx_[rxPos_] : -1; }

private:
  uint8_t addr_ = 0;
  uint8_t tx_[128];
  size_t txLen_ = 0;
  uint8_t rx_[128];
  size_t rxLen_ = 0;
  size_t rxPos_ = 0;
};

extern TwoWire Wire;
