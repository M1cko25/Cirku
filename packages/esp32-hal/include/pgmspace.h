// Cirku ESP32 HAL: pgmspace.h. Flash and RAM share one address space here, so the `_P` / `pgm_read_*`
// helpers read plain memory (same as the ESP cores).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>
#include <string.h>

#define pgm_read_byte(addr) (*(const uint8_t *)(addr))
#define pgm_read_word(addr) (*(const uint16_t *)(addr))
#define pgm_read_dword(addr) (*(const uint32_t *)(addr))
#define pgm_read_float(addr) (*(const float *)(addr))
#define pgm_read_ptr(addr) (*(void *const *)(addr))
#define pgm_read_byte_near(addr) pgm_read_byte(addr)
#define pgm_read_word_near(addr) pgm_read_word(addr)
#define memcpy_P memcpy
#define strlen_P strlen
#define strcmp_P strcmp
#define strncpy_P strncpy
