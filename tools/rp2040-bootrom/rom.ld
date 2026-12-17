/*
 * Cirku RP2040 boot ROM linker script.
 * Copyright (C) 2026 Cirku contributors
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * The image must stay below 64 KB (ROM table pointers are 16-bit). pico-sdk's ROM v2
 * double sincos shim calls three fixed addresses (0x3855, 0x389d, 0x38d9), so the ROM
 * is split into region A (below 0x3854: header, tables, Cirku and most libgcc code), the
 * pinned stubs, and region B (newlib libm, libgcc subdf3 and all read-only data).
 */

ENTRY(rom_reset)

MEMORY {
    ROM (rx) : ORIGIN = 0x00000000, LENGTH = 64K
    RAM (rw) : ORIGIN = 0x20000000, LENGTH = 4K
}

SECTIONS {
    .rom_a 0x0 : {
        KEEP(*(.vectors))
        KEEP(*(.rom_tables))
        *(EXCLUDE_FILE(*libm.a:* *libgcc.a:subdf3.o) .text*)
        . = ALIGN(4);
    } > ROM
    ASSERT(. <= 0x3854, "region A overlaps the pinned sincos stubs")

    .fixed_3854 0x3854 : { KEEP(*(.fixed_3854)) } > ROM
    ASSERT(. <= 0x389c, "stub at 0x3854 too large")
    .fixed_389c 0x389c : { KEEP(*(.fixed_389c)) } > ROM
    .fixed_38d8 0x38d8 : { KEEP(*(.fixed_38d8)) } > ROM

    .rom_b 0x38e0 : {
        *(.text*)
        *(.rodata*)
        . = ALIGN(4);
    } > ROM
    __rom_end = .;

    /* The ROM owns no RAM: any data/bss is a build error. */
    .ram (NOLOAD) : {
        *(.data*)
        *(.bss*)
        *(COMMON)
    } > RAM
    ASSERT(SIZEOF(.ram) == 0, "ROM code must not use RAM (.data/.bss)")

    /DISCARD/ : {
        *(.ARM.exidx*)
        *(.ARM.extab*)
        *(.ARM.attributes)
        *(.comment)
        *(.init_array*)
        *(.fini_array*)
    }
}
