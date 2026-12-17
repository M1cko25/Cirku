# Cirku RP2040 boot ROM

A licence-clean stand-in for the Raspberry Pi RP2040-B1 boot ROM. Cirku uses it to run
Arduino (arduino-pico / pico-sdk) firmware in [rp2040js](https://github.com/wokwi/rp2040js).
The output is `packages/emulators/src/rp2040/bootrom.generated.ts`, which exports
`CIRKU_RP2040_BOOTROM: Uint32Array` (about 32 KB).

## Why it exists

The official B1 boot ROM contains mufplib, the fast float library. Its licence allows use only
on a Raspberry Pi RP2040 device, or under GPLv2. Neither option fits Cirku, which is
GPL-3.0-only. This ROM provides the same interface but uses other code: GCC's libgcc for
soft-float arithmetic and newlib's libm for the elementary functions. It contains no code from
the Raspberry Pi boot ROM or from mufplib. The official ROM was used only as a black box: its
outputs were compared, locally, to confirm edge-case behaviour.

## What it provides

| Area | Contents |
| --- | --- |
| Header (0x10) | Magic `'M','u',0x01`, **ROM version 2** (RP2040-B1, matching rp2040js's `CHIP_ID` revision 1), 16-bit pointers to the function table, data table and `rom_table_lookup` |
| Boot | Core 0: copies the 256-byte boot2 from flash to `0x20041f00` and enters it with `LR = 0`, so boot2 vectors into the app. The initial SP is `0x20041f00`, just below boot2. Blank flash parks the core. There is no CRC check and no USB boot. Core 1 parks in `wait_for_vector`, because rp2040js does not emulate core 1. |
| Functions | `P3 R3 L3 T3` (bit operations, hand-written Thumb that leaves r12 untouched, as pico-sdk requires), `MS S4 MC C4` (memset/memcpy), `IF EX FC CX` (no-ops), `RE RP` (flash erase/program, written to the XIP window that rp2040js maps to its flash array; programming ANDs bits like NOR flash), `UB` (parks the core), `DT DE` (debug trampoline), `WV` |
| Data | `SF` and `SD` (all 32 v2 entries each, size byte at table-2), `CR` (copyright string), `GR` (git revision, 0) |
| Pinned | `0x3854`, `0x389c`, `0x38d8`: the entry points that pico-sdk's ROM-v2 `sincos()` shim (`double_aeabi.S`) calls directly |

### Float/double semantics

These match what firmware observes on a real B1 chip. They were checked by differential
testing against the official ROM (random and special inputs, 5000 per entry). Arithmetic,
compares (including the flag-returning `*_fast_flags` entries) and all conversions are
bit-identical. Specifically:

- Denormal inputs count as signed zero, and denormal results are flushed to signed zero.
- A NaN input counts as an infinity of the same sign. The basic operations never return NaN:
  `inf - inf` gives `+inf`, and `0 * inf`, `0 / 0` and `inf / inf` give an infinity whose sign is
  the XOR of the operand signs.
- `sqrt(x < 0)` gives `-inf`, and `ln(x <= 0)` gives `-inf`.
- Conversions to integer round towards -infinity and saturate. Unsigned conversions clamp
  negative values to 0, and the `fix` variants scale by 2^n first. Conversions from integer
  round to nearest even.
- `fsin` also returns cos in r1, which pico-sdk's `sincosf` uses. `SD` entry 0x48 is a ROM-v3
  style `dsincos` (sin in r0:r1, cos in r2:r3). pico-sdk does not use it for ROM v2.

The elementary functions (sin, cos, tan, exp, ln, atan2) come from newlib. They are within about
1 ulp, which is more accurate than the official ROM near zeros of the function. Their last bits
can therefore differ from real hardware. Inputs outside the documented ROM range (such as
infinity passed to sin) give newlib's result, possibly NaN, while the official ROM returns an
arbitrary finite value.

The ROM uses no RAM; the linker script rejects any `.data` or `.bss`. newlib's `errno` writes
go to a word in ROM.

## Rebuilding

```sh
node tools/rp2040-bootrom/build.mjs           # rebuild and rewrite the generated TS file
node tools/rp2040-bootrom/build.mjs --check   # fail if the generated file is out of date
```

The reference toolchain is `arm-none-eabi-gcc` 12.3.0: the pqt-gcc 2.2.0 toolchain that
arduino-pico 3.9.5 installs. By default the script looks for it in
`<tmp>/rpcore/data/packages/rp2040/tools/pqt-gcc/2.2.0-d04e724/bin/` and then on `PATH`. Set
`CIRKU_ARM_GCC` to point at another `arm-none-eabi-gcc`. Its newlib (libm) and libgcc
multilibs are linked in, so the image is only byte-identical when the same toolchain
version is used. The script checks the layout pico-sdk depends on: the header, Thumb bits,
the table sizes and the pinned stubs.

Files:

- `rom.S`: vectors, header, lookup tables, boot path, bit operations, flag compares, sincos stubs
- `rom.c`: `rom_table_lookup`, memset/memcpy, flash erase/program, `__errno`
- `fp.c`: the `SF` / `SD` table entries
- `rom.ld`: memory layout (region A below 0x3854, the pinned stubs, region B from 0x38e0)

Tests: `packages/emulators/src/rp2040/bootrom.test.ts` boots arduino-pico 3.9.5 sketches
(`packages/emulators/src/fixtures/rp2040/*`) on this ROM in rp2040js.

## Licences

- Cirku sources in this directory and the generated file: **GPL-3.0-only**.
- GCC libgcc (soft-float routines linked into the image): GPL-3.0-or-later with the **GCC
  Runtime Library Exception 3.1**.
- newlib libm (linked into the image): BSD-style licences, mainly the Sun Microsystems fdlibm
  notice (`Developed at SunPro... Permission to use, copy, modify, and distribute this software
  is freely granted, provided that this notice is preserved`), plus the Arm Ltd. permissive
  notice on the error-handling helpers. See newlib's `COPYING.NEWLIB`. All of these are compatible
  with GPL-3.0.
- The ROM interface is described by pico-sdk headers (`pico/bootrom.h`,
  `pico/bootrom/sf_table.h`, `pico_float`, `pico_double`, `pico_bit_ops`, `pico_mem_ops`), which
  are BSD-3-Clause, Copyright (c) 2020 Raspberry Pi (Trading) Ltd. No pico-sdk code is copied
  into the image; only table codes, offsets and calling conventions are used.
