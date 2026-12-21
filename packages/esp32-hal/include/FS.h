// Cirku ESP32 HAL: FS / File (Arduino-ESP32 API) on the run's virtual SD card (ADR-095).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>
#include "cirku_host.h"

#define FILE_READ "r"
#define FILE_WRITE "w"
#define FILE_APPEND "a"

namespace fs {

class File : public Stream {
public:
  File() {}
  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t n) override;
  using Print::write;
  int available() override;
  int read() override;
  int peek() override;
  size_t read(uint8_t *buf, size_t n);
  size_t readBytes(char *buf, size_t n) { return read((uint8_t *)buf, n); }
  size_t readBytes(uint8_t *buf, size_t n) { return read(buf, n); }
  void flush() override;
  bool seek(uint32_t pos);
  size_t position() const { return pos_; }
  size_t size() const { return size_; }
  void close();
  operator bool() const { return h_ >= 0 || dir_ >= 0; }
  bool isDirectory() { return dir_ >= 0; }
  const char *name() const { return name_.c_str(); }
  const char *path() const { return path_.c_str(); }
  File openNextFile(const char *mode = FILE_READ);
  void rewindDirectory() {}

private:
  friend class FS;
  int32_t h_ = -1;   // file handle
  int32_t dir_ = -1; // folder iterator
  String path_;
  String name_;
  size_t pos_ = 0;
  size_t size_ = 0;
  int peeked_ = -1;
};

class FS {
public:
  File open(const char *path, const char *mode = FILE_READ, const bool create = false);
  File open(const String &path, const char *mode = FILE_READ, const bool create = false) {
    return open(path.c_str(), mode, create);
  }
  bool exists(const char *path) { return cirku_sd_exists(path) != 0; }
  bool exists(const String &path) { return exists(path.c_str()); }
  bool remove(const char *path) { return cirku_sd_remove(path) != 0; }
  bool remove(const String &path) { return remove(path.c_str()); }
  bool mkdir(const char *path) { return cirku_sd_mkdir(path) != 0; }
  bool mkdir(const String &path) { return mkdir(path.c_str()); }
  bool rmdir(const char *path) { return cirku_sd_rmdir(path) != 0; }
  bool rmdir(const String &path) { return rmdir(path.c_str()); }
  // The virtual card has no rename.
  bool rename(const char *, const char *) { return false; }
};

} // namespace fs

using fs::File;
using fs::FS;

typedef enum { CARD_NONE, CARD_MMC, CARD_SD, CARD_SDHC, CARD_UNKNOWN } sdcard_type_t;
