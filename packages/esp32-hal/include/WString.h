// Cirku ESP32 HAL: Arduino String (heap-backed, like the Arduino core's).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

class __FlashStringHelper;

class String {
public:
  String(const char *s = "") { assign(s ? s : "", s ? strlen(s) : 0); }
  String(const __FlashStringHelper *s) : String(reinterpret_cast<const char *>(s)) {}
  String(const String &o) { assign(o.buf_, o.len_); }
  String(String &&o) noexcept : buf_(o.buf_), len_(o.len_), cap_(o.cap_) {
    o.buf_ = nullptr;
    o.len_ = o.cap_ = 0;
  }
  String(char c) {
    char s[2] = {c, 0};
    assign(s, 1);
  }
  String(unsigned char v, unsigned char base = 10) { fromUnsigned(v, base); }
  String(int v, unsigned char base = 10) { fromSigned(v, base); }
  String(unsigned int v, unsigned char base = 10) { fromUnsigned(v, base); }
  String(long v, unsigned char base = 10) { fromSigned(v, base); }
  String(unsigned long v, unsigned char base = 10) { fromUnsigned(v, base); }
  String(long long v, unsigned char base = 10) { fromSigned(v, base); }
  String(unsigned long long v, unsigned char base = 10) { fromUnsigned(v, base); }
  String(float v, unsigned char decimals = 2) { fromDouble(v, decimals); }
  String(double v, unsigned char decimals = 2) { fromDouble(v, decimals); }
  ~String() { free(buf_); }

  String &operator=(const String &o) {
    if (this != &o) assign(o.buf_, o.len_);
    return *this;
  }
  String &operator=(String &&o) noexcept {
    if (this != &o) {
      free(buf_);
      buf_ = o.buf_;
      len_ = o.len_;
      cap_ = o.cap_;
      o.buf_ = nullptr;
      o.len_ = o.cap_ = 0;
    }
    return *this;
  }
  String &operator=(const char *s) {
    assign(s ? s : "", s ? strlen(s) : 0);
    return *this;
  }

  unsigned int length() const { return len_; }
  const char *c_str() const { return buf_ ? buf_ : ""; }
  bool isEmpty() const { return len_ == 0; }
  char charAt(unsigned int i) const { return i < len_ ? buf_[i] : 0; }
  char operator[](unsigned int i) const { return charAt(i); }
  char &operator[](unsigned int i) {
    static char dummy;
    return i < len_ ? buf_[i] : dummy;
  }
  void setCharAt(unsigned int i, char c) {
    if (i < len_) buf_[i] = c;
  }
  bool reserve(unsigned int size) { return grow(size); }

  bool concat(const String &o) { return append(o.c_str(), o.len_); }
  bool concat(const char *s) { return s ? append(s, strlen(s)) : false; }
  bool concat(const char *s, unsigned int n) { return append(s, n); }
  bool concat(char c) { return append(&c, 1); }
  template <class T> bool concat(T v) { return concat(String(v)); }
  template <class T> String &operator+=(const T &v) {
    concat(v);
    return *this;
  }

  int compareTo(const String &o) const { return strcmp(c_str(), o.c_str()); }
  bool equals(const String &o) const { return len_ == o.len_ && compareTo(o) == 0; }
  bool equals(const char *s) const { return strcmp(c_str(), s ? s : "") == 0; }
  bool equalsIgnoreCase(const String &o) const {
    if (len_ != o.len_) return false;
    for (unsigned int i = 0; i < len_; i++) {
      char a = buf_[i], b = o.buf_[i];
      if (a >= 'A' && a <= 'Z') a += 32;
      if (b >= 'A' && b <= 'Z') b += 32;
      if (a != b) return false;
    }
    return true;
  }
  bool operator==(const String &o) const { return equals(o); }
  bool operator==(const char *s) const { return equals(s); }
  bool operator!=(const String &o) const { return !equals(o); }
  bool operator!=(const char *s) const { return !equals(s); }
  bool operator<(const String &o) const { return compareTo(o) < 0; }
  bool startsWith(const String &p) const {
    return p.len_ <= len_ && strncmp(c_str(), p.c_str(), p.len_) == 0;
  }
  bool endsWith(const String &s) const {
    return s.len_ <= len_ && strcmp(c_str() + len_ - s.len_, s.c_str()) == 0;
  }

  int indexOf(char c, unsigned int from = 0) const {
    if (from >= len_) return -1;
    const char *p = strchr(c_str() + from, c);
    return p ? (int)(p - c_str()) : -1;
  }
  int indexOf(const String &s, unsigned int from = 0) const {
    if (from > len_) return -1;
    const char *p = strstr(c_str() + from, s.c_str());
    return p ? (int)(p - c_str()) : -1;
  }
  int lastIndexOf(char c) const {
    const char *p = strrchr(c_str(), c);
    return p ? (int)(p - c_str()) : -1;
  }
  String substring(unsigned int from) const { return substring(from, len_); }
  String substring(unsigned int from, unsigned int to) const {
    if (from > to) {
      unsigned int t = from;
      from = to;
      to = t;
    }
    if (from > len_) from = len_;
    if (to > len_) to = len_;
    String out;
    out.assign(c_str() + from, to - from);
    return out;
  }
  void replace(const String &find, const String &with) {
    if (find.len_ == 0) return;
    String out;
    unsigned int i = 0;
    while (i < len_) {
      if (strncmp(c_str() + i, find.c_str(), find.len_) == 0) {
        out.concat(with);
        i += find.len_;
      } else {
        out.concat(buf_[i++]);
      }
    }
    *this = static_cast<String &&>(out);
  }
  void remove(unsigned int index, unsigned int count = (unsigned int)-1) {
    if (index >= len_) return;
    if (count > len_ - index) count = len_ - index;
    memmove(buf_ + index, buf_ + index + count, len_ - index - count + 1);
    len_ -= count;
  }
  void toLowerCase() {
    for (unsigned int i = 0; i < len_; i++)
      if (buf_[i] >= 'A' && buf_[i] <= 'Z') buf_[i] += 32;
  }
  void toUpperCase() {
    for (unsigned int i = 0; i < len_; i++)
      if (buf_[i] >= 'a' && buf_[i] <= 'z') buf_[i] -= 32;
  }
  void trim() {
    unsigned int a = 0, b = len_;
    while (a < b && (buf_[a] == ' ' || buf_[a] == '\t' || buf_[a] == '\r' || buf_[a] == '\n')) a++;
    while (b > a &&
           (buf_[b - 1] == ' ' || buf_[b - 1] == '\t' || buf_[b - 1] == '\r' || buf_[b - 1] == '\n'))
      b--;
    *this = substring(a, b);
  }
  long toInt() const { return atol(c_str()); }
  float toFloat() const { return (float)atof(c_str()); }
  double toDouble() const { return atof(c_str()); }
  void getBytes(unsigned char *out, unsigned int size, unsigned int from = 0) const {
    if (!size) return;
    unsigned int n = from < len_ ? len_ - from : 0;
    if (n > size - 1) n = size - 1;
    memcpy(out, c_str() + from, n);
    out[n] = 0;
  }
  void toCharArray(char *out, unsigned int size, unsigned int from = 0) const {
    getBytes((unsigned char *)out, size, from);
  }

private:
  char *buf_ = nullptr;
  unsigned int len_ = 0;
  unsigned int cap_ = 0;

  bool grow(unsigned int size) {
    if (buf_ && cap_ >= size) return true;
    char *n = (char *)realloc(buf_, size + 1);
    if (!n) return false;
    if (!buf_) n[0] = 0;
    buf_ = n;
    cap_ = size;
    return true;
  }
  void assign(const char *s, unsigned int n) {
    if (!grow(n)) return;
    memmove(buf_, s, n);
    buf_[n] = 0;
    len_ = n;
  }
  bool append(const char *s, unsigned int n) {
    if (!grow(len_ + n)) return false;
    memmove(buf_ + len_, s, n);
    len_ += n;
    buf_[len_] = 0;
    return true;
  }
  void fromUnsigned(unsigned long long v, unsigned char base) {
    char tmp[66];
    char *p = tmp + sizeof(tmp) - 1;
    *p = 0;
    if (base < 2) base = 10;
    do {
      unsigned d = (unsigned)(v % base);
      *--p = (char)(d < 10 ? '0' + d : 'a' + d - 10);
      v /= base;
    } while (v);
    assign(p, (unsigned int)strlen(p));
  }
  void fromSigned(long long v, unsigned char base) {
    if (v < 0 && base == 10) {
      fromUnsigned((unsigned long long)(-v), base);
      String neg("-");
      neg.concat(*this);
      *this = static_cast<String &&>(neg);
    } else {
      fromUnsigned((unsigned long long)v, base);
    }
  }
  void fromDouble(double v, unsigned char decimals) {
    char tmp[48];
    snprintf(tmp, sizeof(tmp), "%.*f", decimals, v);
    assign(tmp, (unsigned int)strlen(tmp));
  }
};

inline String operator+(const String &a, const String &b) {
  String r(a);
  r.concat(b);
  return r;
}
inline String operator+(const String &a, const char *b) {
  String r(a);
  r.concat(b);
  return r;
}
inline String operator+(const char *a, const String &b) {
  String r(a);
  r.concat(b);
  return r;
}
template <class T> inline String operator+(const String &a, T b) {
  String r(a);
  r.concat(String(b));
  return r;
}
