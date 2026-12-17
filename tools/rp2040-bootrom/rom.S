/*
 * Cirku RP2040 boot ROM: vectors, ROM header, lookup tables and the hand-written
 * Thumb routines (boot path, bit operations, flag-returning compares, double sincos).
 *
 * Copyright (C) 2026 Cirku contributors
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Written from the public interface described by pico-sdk (BSD-3-Clause:
 * pico/bootrom.h, pico/bootrom/sf_table.h, pico_float, pico_double, pico_bit_ops,
 * pico_mem_ops) and the RP2040 datasheet. No code from the Raspberry Pi boot ROM
 * (and nothing from mufplib) is used.
 */

    .syntax unified
    .cpu cortex-m0plus
    .thumb

#define ROM_CODE(a, b) ((a) | ((b) << 8))
#define SIO_BASE 0xd0000000
#define BOOT2_RAM 0x20041f00

/* -------------------------------------------------------------------------- */
/* 0x0000: vector table and ROM header (layout read by pico-sdk)               */
/* -------------------------------------------------------------------------- */
    .section .vectors, "ax"
    .global __vectors
__vectors:
    .word BOOT2_RAM             /* 0x00 initial SP: stack grows down below boot2 */
    .word rom_reset             /* 0x04 reset */
    .word rom_hang              /* 0x08 NMI */
    .word rom_hang              /* 0x0c HardFault */
    .byte 'M', 'u', 0x01        /* 0x10 magic */
    .byte 0x02                  /* 0x13 ROM version: 2 == RP2040-B1 */
    .hword func_table           /* 0x14 */
    .hword data_table           /* 0x16 */
    .hword rom_table_lookup + 1 /* 0x18 (Thumb) */
    .hword 0

/* -------------------------------------------------------------------------- */
/* Lookup tables                                                               */
/* -------------------------------------------------------------------------- */
    .section .rom_tables, "a"
    .balign 4
func_table:
    .hword ROM_CODE('P', '3'), rom_popcount32 + 1
    .hword ROM_CODE('R', '3'), rom_reverse32 + 1
    .hword ROM_CODE('L', '3'), rom_clz32 + 1
    .hword ROM_CODE('T', '3'), rom_ctz32 + 1
    .hword ROM_CODE('M', 'S'), rom_memset + 1
    .hword ROM_CODE('S', '4'), rom_memset4 + 1
    .hword ROM_CODE('M', 'C'), rom_memcpy + 1
    .hword ROM_CODE('C', '4'), rom_memcpy44 + 1
    .hword ROM_CODE('U', 'B'), rom_reset_usb_boot + 1
    .hword ROM_CODE('D', 'T'), rom_debug_trampoline + 1
    .hword ROM_CODE('D', 'E'), rom_debug_trampoline_end + 1
    .hword ROM_CODE('W', 'V'), rom_wait_for_vector + 1
    .hword ROM_CODE('I', 'F'), rom_connect_internal_flash + 1
    .hword ROM_CODE('E', 'X'), rom_flash_exit_xip + 1
    .hword ROM_CODE('R', 'E'), rom_flash_range_erase + 1
    .hword ROM_CODE('R', 'P'), rom_flash_range_program + 1
    .hword ROM_CODE('F', 'C'), rom_flash_flush_cache + 1
    .hword ROM_CODE('C', 'X'), rom_flash_enter_cmd_xip + 1
    .hword 0, 0

data_table:
    .hword ROM_CODE('S', 'F'), sf_table
    .hword ROM_CODE('S', 'D'), sd_table
    .hword ROM_CODE('C', 'R'), copyright_string
    .hword ROM_CODE('G', 'R'), git_revision
    .hword 0, 0

    .balign 4
git_revision:
    .word 0

copyright_string:
    .asciz "Cirku RP2040 ROM, GPL-3.0-only"

/* pico-sdk reads the table size in words from the byte two before the table. */
    .balign 4
    .hword 0
    .hword 32
sf_table:
    .word rom_fadd              /* 0x00 */
    .word rom_fsub              /* 0x04 */
    .word rom_fmul              /* 0x08 */
    .word rom_fdiv              /* 0x0c */
    .word rom_fcmp_fast         /* 0x10 */
    .word rom_fcmp_fast_flags   /* 0x14 */
    .word rom_fsqrt             /* 0x18 */
    .word rom_float2int         /* 0x1c */
    .word rom_float2fix         /* 0x20 */
    .word rom_float2uint        /* 0x24 */
    .word rom_float2ufix        /* 0x28 */
    .word rom_int2float         /* 0x2c */
    .word rom_fix2float         /* 0x30 */
    .word rom_uint2float        /* 0x34 */
    .word rom_ufix2float        /* 0x38 */
    .word rom_fcos              /* 0x3c */
    .word rom_fsin              /* 0x40: sin in r0, cos in r1 (sincosf relies on it) */
    .word rom_ftan              /* 0x44 */
    .word rom_fsin              /* 0x48: sincos (unused by the SDK for ROM v2) */
    .word rom_fexp              /* 0x4c */
    .word rom_fln               /* 0x50 */
    .word rom_fcmp              /* 0x54 */
    .word rom_fatan2            /* 0x58 */
    .word rom_int642float       /* 0x5c */
    .word rom_fix642float       /* 0x60 */
    .word rom_uint642float      /* 0x64 */
    .word rom_ufix642float      /* 0x68 */
    .word rom_float2int64       /* 0x6c */
    .word rom_float2fix64       /* 0x70 */
    .word rom_float2uint64      /* 0x74 */
    .word rom_float2ufix64      /* 0x78 */
    .word rom_float2double      /* 0x7c */

    .hword 0
    .hword 32
sd_table:
    .word rom_dadd              /* 0x00 */
    .word rom_dsub              /* 0x04 */
    .word rom_dmul              /* 0x08 */
    .word rom_ddiv              /* 0x0c */
    .word rom_dcmp_fast         /* 0x10 */
    .word rom_dcmp_fast_flags   /* 0x14 */
    .word rom_dsqrt             /* 0x18 */
    .word rom_double2int        /* 0x1c */
    .word rom_double2fix        /* 0x20 */
    .word rom_double2uint       /* 0x24 */
    .word rom_double2ufix       /* 0x28 */
    .word rom_int2double        /* 0x2c */
    .word rom_fix2double        /* 0x30 */
    .word rom_uint2double       /* 0x34 */
    .word rom_ufix2double       /* 0x38 */
    .word rom_dcos              /* 0x3c */
    .word rom_dsin              /* 0x40 */
    .word rom_dtan              /* 0x44 */
    .word rom_dsincos           /* 0x48: sin in r0:r1, cos in r2:r3 (ROM v3 style) */
    .word rom_dexp              /* 0x4c */
    .word rom_dln               /* 0x50 */
    .word rom_dcmp              /* 0x54 */
    .word rom_datan2            /* 0x58 */
    .word rom_int642double      /* 0x5c */
    .word rom_fix642double      /* 0x60 */
    .word rom_uint642double     /* 0x64 */
    .word rom_ufix642double     /* 0x68 */
    .word rom_double2int64      /* 0x6c */
    .word rom_double2fix64      /* 0x70 */
    .word rom_double2uint64     /* 0x74 */
    .word rom_double2ufix64     /* 0x78 */
    .word rom_double2float      /* 0x7c */

/* -------------------------------------------------------------------------- */
/* Boot path                                                                   */
/* -------------------------------------------------------------------------- */
    .section .text.rom_reset, "ax"
    .global rom_reset
    .thumb_func
rom_reset:
    ldr r0, =SIO_BASE
    ldr r0, [r0]                /* SIO CPUID: 0 on core 0 */
    cmp r0, #0
    bne rom_wait_for_vector
    ldr r0, =0x10000000         /* flash (XIP) */
    ldr r1, [r0]
    adds r1, #1
    beq rom_hang                /* blank flash: nothing to boot */
    ldr r1, =BOOT2_RAM
    movs r2, #0
1:  ldr r3, [r0, r2]            /* copy the 256-byte boot2 into SRAM */
    str r3, [r1, r2]
    adds r2, #4
    cmp r2, #252
    bls 1b
    movs r0, #0
    mov lr, r0                  /* LR == 0: boot2 vectors into the flash image */
    adds r1, #1
    bx r1

    .global rom_hang
    .thumb_func
rom_hang:
    wfi
    b rom_hang

    .global rom_reset_usb_boot
    .thumb_func
rom_reset_usb_boot:            /* USB boot is not emulated: park the core */
    cpsid i
    b rom_hang

    .global rom_wait_for_vector
    .thumb_func
rom_wait_for_vector:           /* core 1 is not emulated by rp2040js: park it */
    wfe
    b rom_wait_for_vector

    .global rom_debug_trampoline, rom_debug_trampoline_end
    .thumb_func
rom_debug_trampoline:          /* call the function in r7, then break */
    blx r7
    .thumb_func
rom_debug_trampoline_end:
    bkpt #0
    b rom_debug_trampoline_end

    .global rom_connect_internal_flash, rom_flash_exit_xip, rom_flash_flush_cache
    .global rom_flash_enter_cmd_xip
    .thumb_func
rom_connect_internal_flash:
    .thumb_func
rom_flash_exit_xip:
    .thumb_func
rom_flash_flush_cache:
    .thumb_func
rom_flash_enter_cmd_xip:
    bx lr                       /* emulated flash needs no QSPI/XIP set-up */

/* -------------------------------------------------------------------------- */
/* Bit operations. pico-sdk keeps live values in ip (r12) across calls to      */
/* clz32, popcount32 and reverse32, so these must only touch r0-r3.            */
/* -------------------------------------------------------------------------- */
    .section .text.rom_bitops, "ax"
    .global rom_popcount32
    .thumb_func
rom_popcount32:
    lsrs r1, r0, #1
    ldr r2, =0x55555555
    ands r1, r2
    subs r0, r0, r1
    ldr r2, =0x33333333
    lsrs r1, r0, #2
    ands r0, r2
    ands r1, r2
    adds r0, r0, r1
    lsrs r1, r0, #4
    adds r0, r0, r1
    ldr r2, =0x0f0f0f0f
    ands r0, r2
    ldr r2, =0x01010101
    muls r0, r2
    lsrs r0, r0, #24
    bx lr

    .global rom_reverse32
    .thumb_func
rom_reverse32:
    ldr r2, =0x55555555
    lsrs r1, r0, #1
    ands r1, r2
    ands r0, r2
    lsls r0, r0, #1
    orrs r0, r1
    ldr r2, =0x33333333
    lsrs r1, r0, #2
    ands r1, r2
    ands r0, r2
    lsls r0, r0, #2
    orrs r0, r1
    ldr r2, =0x0f0f0f0f
    lsrs r1, r0, #4
    ands r1, r2
    ands r0, r2
    lsls r0, r0, #4
    orrs r0, r1
    rev r0, r0
    bx lr

    .global rom_clz32
    .thumb_func
rom_clz32:
    movs r1, #0
    cmp r0, #0
    beq 6f
    lsrs r2, r0, #16
    bne 1f
    lsls r0, r0, #16
    adds r1, #16
1:  lsrs r2, r0, #24
    bne 2f
    lsls r0, r0, #8
    adds r1, #8
2:  lsrs r2, r0, #28
    bne 3f
    lsls r0, r0, #4
    adds r1, #4
3:  lsrs r2, r0, #30
    bne 4f
    lsls r0, r0, #2
    adds r1, #2
4:  lsrs r2, r0, #31
    bne 5f
    adds r1, #1
5:  mov r0, r1
    bx lr
6:  movs r0, #32
    bx lr

    .global rom_ctz32
    .thumb_func
rom_ctz32:
    movs r1, #0
    cmp r0, #0
    beq 6f
    lsls r2, r0, #16
    bne 1f
    lsrs r0, r0, #16
    adds r1, #16
1:  lsls r2, r0, #24
    bne 2f
    lsrs r0, r0, #8
    adds r1, #8
2:  lsls r2, r0, #28
    bne 3f
    lsrs r0, r0, #4
    adds r1, #4
3:  lsls r2, r0, #30
    bne 4f
    lsrs r0, r0, #2
    adds r1, #2
4:  lsls r2, r0, #31
    bne 5f
    adds r1, #1
5:  mov r0, r1
    bx lr
6:  movs r0, #32
    bx lr

/* -------------------------------------------------------------------------- */
/* Compares that also return the result in the flags (as "cmp r0, #0").       */
/* -------------------------------------------------------------------------- */
    .section .text.rom_cmp_flags, "ax"
    .global rom_fcmp_fast_flags
    .thumb_func
rom_fcmp_fast_flags:
    push {lr}
    bl rom_fcmp_fast
    cmp r0, #0
    pop {pc}

    .global rom_dcmp_fast_flags
    .thumb_func
rom_dcmp_fast_flags:
    push {lr}
    bl rom_dcmp_fast
    cmp r0, #0
    pop {pc}

/* -------------------------------------------------------------------------- */
/* Double sincos                                                               */
/* -------------------------------------------------------------------------- */
    .section .text.rom_dsincos, "ax"
    .global rom_dsincos
    .thumb_func
rom_dsincos:                    /* x in r0:r1 -> sin in r0:r1, cos in r2:r3 */
    push {lr}
    sub sp, #16
    mov r2, sp
    add r3, sp, #8
    bl rom_dsincos_c
    pop {r0-r3}
    pop {pc}

/*
 * pico-sdk's sincos() for ROM version 2 (double_aeabi.S, dsincos_shim_v2) calls
 * three fixed ROM addresses: 0x3855 (x in r0:r1, result in r0 is kept in r12),
 * then 0x389d (returns cos in r0:r1, must keep r12), then 0x38d9 with r0 = r12
 * (returns sin in r0:r1). The shim saves r4-r11 around the sequence, so the
 * results are parked in r8-r11. Debug builds of the SDK check the first
 * halfword at each address (0xb500, 0x4659, 0x4649), which these sequences
 * naturally start with. The linker script pins the sections.
 */
    .section .fixed_3854, "ax"
    .thumb_func
v2_dsincos_internal:            /* @ 0x3854 */
    push {lr}
    bl rom_dsincos
    mov r8, r0
    mov r9, r1
    mov r10, r2
    mov r11, r3
    pop {pc}

    .section .fixed_389c, "ax"
    .thumb_func
v2_dcos_finish:                 /* @ 0x389c */
    mov r1, r11
    mov r0, r10
    bx lr

    .section .fixed_38d8, "ax"
    .thumb_func
v2_dsin_finish:                 /* @ 0x38d8 */
    mov r1, r9
    mov r0, r8
    bx lr
