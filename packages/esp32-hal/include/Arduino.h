// Cirku ESP32 HAL: the Arduino core API for sketches compiled to WebAssembly (ADR-046).
// Behavioural fidelity: pins, time, Serial, Wire, Wi-Fi, MQTT and HTTP behave like
// Arduino-ESP32; registers, FreeRTOS and the second core are not modelled.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once

#include <math.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cirku_host.h"

typedef uint8_t byte;
typedef bool boolean;
typedef uint16_t word;

#define HIGH 0x1
#define LOW 0x0
#define INPUT 0x01
#define OUTPUT 0x03
#define PULLUP 0x04
#define INPUT_PULLUP 0x05
#define PULLDOWN 0x08
#define INPUT_PULLDOWN 0x09
#define OPEN_DRAIN 0x10
#define OUTPUT_OPEN_DRAIN 0x13
#define LED_BUILTIN 2
#define BUILTIN_LED 2

#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2

#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105

#ifndef ARDUINO
#define ARDUINO 10819
#endif
#ifdef __cplusplus
// Flash and RAM share one address space here, but F("x") keeps its own type as in the ESP cores:
// libraries return it and overload on it.
class __FlashStringHelper;
#define FPSTR(p) (reinterpret_cast<const __FlashStringHelper *>(p))
#define F(s) FPSTR(PSTR(s))
#endif
#define PSTR(s) (s)
#define PROGMEM
#include "pgmspace.h" // the ESP cores' Arduino.h brings pgm_read_* in too
#define IRAM_ATTR
#define bit(b) (1UL << (b))
#define bitRead(value, b) (((value) >> (b)) & 0x01)
#define bitSet(value, b) ((value) |= (1UL << (b)))
#define bitClear(value, b) ((value) &= ~(1UL << (b)))
#define bitWrite(value, b, v) ((v) ? bitSet(value, b) : bitClear(value, b))
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define radians(deg) ((deg) * DEG_TO_RAD)
#define degrees(rad) ((rad) * RAD_TO_DEG)
#define sq(x) ((x) * (x))
// Timing-critical libraries (Adafruit DHT) block interrupts and size loops in clock cycles. A
// simulated ESP32 has no interrupts to block; the clock is the nominal 240 MHz.
#define clockCyclesPerMicrosecond() (240L)
#define microsecondsToClockCycles(a) ((a) * clockCyclesPerMicrosecond())
#define clockCyclesToMicroseconds(a) ((a) / clockCyclesPerMicrosecond())
inline void interrupts() {}
inline void noInterrupts() {}

// Port registers for libraries with a fast-pin path (Adafruit BusIO software SPI): there are no
// registers in the simulation, so these point at one scratch word.
#ifdef __cplusplus
typedef volatile uint32_t PortReg;
typedef uint32_t PortMask;
inline volatile uint32_t cirku_scratch_port;
#define digitalPinToPort(pin) (0)
#define digitalPinToBitMask(pin) (1UL << ((pin) & 31))
#define portOutputRegister(port) (&cirku_scratch_port)
#define portInputRegister(port) (&cirku_scratch_port)
#endif

#ifdef CIRKU_ESP8266
// ESP8266 (NodeMCU / ESP-01), built with -DCIRKU_ESP8266: sketches use the NodeMCU labels or raw
// GPIO numbers. The built-in LED is GPIO2 (D4), active LOW. The ADC is 10 bit on A0.
#define PWMRANGE 1023
#define ADC_BITS_DEFAULT 10
#define ESP_CHIP_MODEL "ESP8266EX (Cirku)"
#define ESP_CPU_MHZ 80
// ESP8266 core call that libraries (Adafruit GFX) sprinkle into long loops: nothing to yield to here.
#define optimistic_yield(us) ((void)0)
#define ESP_FREE_HEAP 40000
#define ESP_HEAP_SIZE 81920
#ifdef __cplusplus
static const uint8_t D0 = 16, D1 = 5, D2 = 4, D3 = 0, D4 = 2, D5 = 14, D6 = 12, D7 = 13, D8 = 15;
static const uint8_t RX = 3, TX = 1, SDA = 4, SCL = 5, A0 = 17;
static const uint8_t SD2 = 9, SD3 = 10;
static const uint8_t SS = 15, MOSI = 13, MISO = 12, SCK = 14;
#endif
#else
#define PWMRANGE 255
#define ADC_BITS_DEFAULT 12
#define ESP_CHIP_MODEL "ESP32-D0WD (Cirku)"
#define ESP_CPU_MHZ 240
#define ESP_FREE_HEAP 280000
#define ESP_HEAP_SIZE 327680
#ifdef __cplusplus
static const uint8_t SDA = 21, SCL = 22, SS = 5, MOSI = 23, MISO = 19, SCK = 18;
#endif
#endif

#ifdef __cplusplus
template <class T, class U> constexpr auto min(const T &a, const U &b) -> decltype(a < b ? a : b) {
  return b < a ? b : a;
}
template <class T, class U> constexpr auto max(const T &a, const U &b) -> decltype(a < b ? a : b) {
  return a < b ? b : a;
}
template <class T, class L, class H> constexpr T constrain(T x, L lo, H hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

extern "C" {
#endif

void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t value);
int digitalRead(uint8_t pin);
uint16_t analogRead(uint8_t pin);
uint32_t analogReadMilliVolts(uint8_t pin);
void analogWrite(uint8_t pin, int value);
void analogReadResolution(uint8_t bits);
unsigned long millis(void);
unsigned long micros(void);
void delay(uint32_t ms);
void delayMicroseconds(uint32_t us);
void yield(void);
long map(long x, long in_min, long in_max, long out_min, long out_max);
void randomSeed(unsigned long seed);
long random_max(long max);
long random_range(long min, long max);
uint32_t esp_random(void);
unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout);
void tone(uint8_t pin, unsigned int frequency, unsigned long duration);
void noTone(uint8_t pin);

#ifdef __cplusplus
}
inline long random(long max) { return random_max(max); }
inline long random(long min, long max) { return random_range(min, max); }
inline unsigned long pulseIn(uint8_t pin, uint8_t state) { return pulseIn(pin, state, 1000000UL); }
inline void tone(uint8_t pin, unsigned int frequency) { tone(pin, frequency, 0); }
#ifndef CIRKU_ESP8266
#include "esp32-hal-ledc.h"
#endif

void setup(void);
void loop(void);

#include "WString.h"
#include "Print.h"
#include "HardwareSerial.h"
#include "IPAddress.h"

struct EspClass {
  uint32_t getFreeHeap() { return ESP_FREE_HEAP; }
  uint32_t getHeapSize() { return ESP_HEAP_SIZE; }
  uint32_t getCpuFreqMHz() { return ESP_CPU_MHZ; }
  const char *getChipModel() { return ESP_CHIP_MODEL; }
  uint32_t getChipId() { return 0xC1B0; }
  void restart();
  void reset() { restart(); }
};
extern EspClass ESP;
#endif
