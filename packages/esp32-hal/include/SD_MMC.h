// Cirku ESP32 HAL: SD_MMC (the ESP32-CAM's SD slot) and SD on the run's virtual SD card (ADR-095).
// The card is empty at the start of every run and is shared by the boards of the project.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include "FS.h"

namespace fs {

class SDMMCFS : public FS {
public:
  bool begin(const char *mountpoint = "/sdcard", bool mode1bit = false, bool format_if_mount_failed = false,
             int sdmmc_frequency = 20000, uint8_t maxOpenFiles = 5) {
    mounted_ = cirku_sd_begin() != 0;
    return mounted_;
  }
  // SD.begin(csPin, SPI, frequency, mountpoint, maxFiles)
  bool begin(uint8_t, void * = nullptr, uint32_t = 4000000, const char * = "/sd", uint8_t = 5) {
    return begin();
  }
  bool setPins(int, int, int) { return true; }
  bool setPins(int, int, int, int, int, int) { return true; }
  void end() {
    cirku_sd_end();
    mounted_ = false;
  }
  uint8_t cardType() { return mounted_ ? CARD_SDHC : CARD_NONE; }
  uint64_t cardSize() { return mounted_ ? (uint64_t)cirku_sd_total() : 0; }
  uint64_t totalBytes() { return cardSize(); }
  uint64_t usedBytes() { return mounted_ ? (uint64_t)cirku_sd_used() : 0; }

private:
  bool mounted_ = false;
};

} // namespace fs

extern fs::SDMMCFS SD_MMC;
