// Cirku ESP32 HAL: Serial (UART0, the Serial Monitor), Serial1 and Serial2.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include "Print.h"

class Stream : public Print {
public:
  virtual int available() = 0;
  virtual int read() = 0;
  virtual int peek() = 0;
  void setTimeout(unsigned long ms) { timeout_ = ms; }
  String readString();
  String readStringUntil(char terminator);
  size_t readBytes(uint8_t *buf, size_t n);
  size_t readBytes(char *buf, size_t n) { return readBytes((uint8_t *)buf, n); }
  long parseInt();
  float parseFloat();

protected:
  int timedRead();
  unsigned long timeout_ = 1000;
};

class HardwareSerial : public Stream {
public:
  explicit HardwareSerial(int port) : port_(port) {}
  void begin(unsigned long baud, uint32_t config = 0, int8_t rx = -1, int8_t tx = -1) {
    baud_ = baud;
  }
  void end() {}
  int available() override;
  int read() override;
  int peek() override;
  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t n) override;
  using Print::write;
  operator bool() const { return true; }
  unsigned long baudRate() const { return baud_; }

private:
  int port_;
  int peeked_ = -1;
  unsigned long baud_ = 115200;
};

extern HardwareSerial Serial;
extern HardwareSerial Serial1;
extern HardwareSerial Serial2;
