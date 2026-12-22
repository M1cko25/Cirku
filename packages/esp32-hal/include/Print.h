// Cirku ESP32 HAL: Arduino Print (print/println/printf on any byte sink).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include "WString.h"

class Print;
class Printable {
public:
  virtual ~Printable() {}
  virtual size_t printTo(Print &p) const = 0;
};

class Print {
public:
  virtual ~Print() {}
  virtual size_t write(uint8_t b) = 0;
  virtual size_t write(const uint8_t *buf, size_t n) {
    size_t out = 0;
    while (n--) out += write(*buf++);
    return out;
  }
  size_t write(const char *s) { return s ? write((const uint8_t *)s, strlen(s)) : 0; }
  size_t write(const char *s, size_t n) { return write((const uint8_t *)s, n); }
  // As in the Arduino core: write(0) must pick the byte overload, not a null pointer.
  size_t write(int n) { return write((uint8_t)n); }
  size_t write(unsigned int n) { return write((uint8_t)n); }
  size_t write(long n) { return write((uint8_t)n); }
  size_t write(unsigned long n) { return write((uint8_t)n); }

  size_t print(const String &s) { return write(s.c_str(), s.length()); }
  size_t print(const char *s) { return write(s); }
  size_t print(const __FlashStringHelper *s) { return write(reinterpret_cast<const char *>(s)); }
  size_t print(char c) { return write((uint8_t)c); }
  size_t print(unsigned char v, int base = 10) { return printBased(v, base); }
  size_t print(int v, int base = 10) { return printBased(v, base); }
  size_t print(unsigned int v, int base = 10) { return printBased(v, base); }
  size_t print(long v, int base = 10) { return printBased(v, base); }
  size_t print(unsigned long v, int base = 10) { return printBased(v, base); }
  size_t print(long long v, int base = 10) { return printBased(v, base); }
  size_t print(unsigned long long v, int base = 10) {
    return printBased(v, base);
  }
  size_t print(double v, int digits = 2) { return print(String(v, (unsigned char)digits)); }
  size_t print(const Printable &p) { return p.printTo(*this); }

  // print(255, HEX) is "FF" in the Arduino cores, while String(255, HEX) is "ff".
  template <class T> size_t printBased(T v, int base) {
    String s(v, (unsigned char)base);
    if (base > 10) s.toUpperCase();
    return print(s);
  }

  size_t println() { return write("\r\n"); }
  template <class T> size_t println(const T &v) { return print(v) + println(); }
  template <class T> size_t println(const T &v, int fmt) { return print(v, fmt) + println(); }

  size_t printf(const char *fmt, ...) __attribute__((format(printf, 2, 3))) {
    char small[128];
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(small, sizeof(small), fmt, ap);
    va_end(ap);
    if (n < 0) return 0;
    if ((size_t)n < sizeof(small)) return write((const uint8_t *)small, (size_t)n);
    char *big = (char *)malloc((size_t)n + 1);
    if (!big) return 0;
    va_start(ap, fmt);
    vsnprintf(big, (size_t)n + 1, fmt, ap);
    va_end(ap);
    size_t out = write((const uint8_t *)big, (size_t)n);
    free(big);
    return out;
  }
  virtual void flush() {}
};
