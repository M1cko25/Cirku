/*
 * Cirku RP2040 boot ROM: table lookup, memory and flash routines.
 *
 * Copyright (C) 2026 Cirku contributors
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Function signatures follow pico-sdk's pico/bootrom.h (BSD-3-Clause). The ROM owns no
 * RAM: everything here works on the caller's stack only.
 */

#include <stddef.h>
#include <stdint.h>

#define XIP_BASE 0x10000000u
#define FLASH_SECTOR 4096u
/* rp2040js backs 16 MB of flash; stay inside it. */
#define FLASH_LIMIT (16u * 1024u * 1024u)

void *rom_table_lookup(const uint16_t *table, uint32_t code) {
    for (; table[0]; table += 2) {
        if (table[0] == code) return (void *)(uintptr_t)table[1];
    }
    return NULL;
}

uint8_t *rom_memset(uint8_t *ptr, uint8_t c, uint32_t n) {
    uint8_t *p = ptr;
    while (n && ((uintptr_t)p & 3)) {
        *p++ = c;
        n--;
    }
    uint32_t w = c * 0x01010101u;
    uint32_t *wp = (uint32_t *)p;
    while (n >= 16) {
        wp[0] = w;
        wp[1] = w;
        wp[2] = w;
        wp[3] = w;
        wp += 4;
        n -= 16;
    }
    while (n >= 4) {
        *wp++ = w;
        n -= 4;
    }
    p = (uint8_t *)wp;
    while (n--) *p++ = c;
    return ptr;
}

uint32_t *rom_memset4(uint32_t *ptr, uint8_t c, uint32_t n) {
    return (uint32_t *)rom_memset((uint8_t *)ptr, c, n);
}

void *rom_memcpy(uint8_t *dest, const uint8_t *src, uint32_t n) {
    uint8_t *d = dest;
    if ((((uintptr_t)d ^ (uintptr_t)src) & 3) == 0) {
        while (n && ((uintptr_t)d & 3)) {
            *d++ = *src++;
            n--;
        }
        uint32_t *wd = (uint32_t *)d;
        const uint32_t *ws = (const uint32_t *)src;
        while (n >= 16) {
            wd[0] = ws[0];
            wd[1] = ws[1];
            wd[2] = ws[2];
            wd[3] = ws[3];
            wd += 4;
            ws += 4;
            n -= 16;
        }
        while (n >= 4) {
            *wd++ = *ws++;
            n -= 4;
        }
        d = (uint8_t *)wd;
        src = (const uint8_t *)ws;
    }
    while (n--) *d++ = *src++;
    return dest;
}

uint32_t *rom_memcpy44(uint32_t *dest, const uint32_t *src, uint32_t n) {
    return (uint32_t *)rom_memcpy((uint8_t *)dest, (const uint8_t *)src, n);
}

/*
 * Flash programming. rp2040js maps flash straight into the XIP window and accepts
 * writes there, so erase/program act on the XIP alias directly (no QSPI traffic).
 */
void rom_flash_range_erase(uint32_t addr, size_t count, uint32_t block_size, uint8_t block_cmd) {
    (void)block_size;
    (void)block_cmd;
    uint32_t start = addr & ~(FLASH_SECTOR - 1);
    uint32_t end = (addr + count + FLASH_SECTOR - 1) & ~(FLASH_SECTOR - 1);
    if (end > FLASH_LIMIT) end = FLASH_LIMIT;
    for (uint32_t a = start; a < end; a += 4) *(volatile uint32_t *)(XIP_BASE + a) = 0xffffffffu;
}

void rom_flash_range_program(uint32_t addr, const uint8_t *data, size_t count) {
    if (addr >= FLASH_LIMIT) return;
    if (count > FLASH_LIMIT - addr) count = FLASH_LIMIT - addr;
    /* NOR flash programming can only clear bits. */
    if (((addr | (uintptr_t)data | count) & 3) == 0) {
        const uint32_t *src = (const uint32_t *)data;
        for (uint32_t i = 0; i < count; i += 4) {
            volatile uint32_t *dst = (volatile uint32_t *)(XIP_BASE + addr + i);
            *dst = *dst & *src++;
        }
    } else {
        for (uint32_t i = 0; i < count; i++) {
            volatile uint8_t *dst = (volatile uint8_t *)(XIP_BASE + addr + i);
            *dst = *dst & data[i];
        }
    }
}

/*
 * newlib's libm reports range errors through errno. The ROM has no RAM of its own, so
 * errno points at a ROM word: writes are ignored on silicon (and harmless in rp2040js).
 */
static const int errno_sink = 0;
int *__errno(void) {
    return (int *)&errno_sink;
}
