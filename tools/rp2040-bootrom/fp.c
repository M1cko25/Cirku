/*
 * Cirku RP2040 boot ROM: the soft float ('SF') and soft double ('SD') table entries.
 *
 * Copyright (C) 2026 Cirku contributors
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Arithmetic comes from GCC's libgcc soft-float routines (GPL-3.0 with the GCC Runtime
 * Library Exception) and the elementary functions from newlib's libm (BSD-style
 * licences: Sun Microsystems fdlibm notice, Arm Ltd. notice). This file only
 * adds the edge-case behaviour that pico-sdk and firmware observe from the RP2040 ROM,
 * established by black-box comparison of outputs and the RP2040 datasheet:
 *
 *  - denormal inputs are treated as signed zero, denormal results are flushed to signed zero;
 *  - NaN inputs are treated as infinities of the same sign and no entry returns NaN for
 *    the basic operations (inf - inf gives +inf, 0 * inf and 0 / 0 give an infinity whose
 *    sign is the XOR of the operand signs);
 *  - sqrt of a negative number gives -inf, ln of x <= 0 gives -inf;
 *  - float/double to integer conversions round towards -infinity and saturate (unsigned
 *    ones clamp negative values to 0); the fixed-point variants scale by 2^n first.
 *  - fix-to-float conversions round to nearest even.
 *
 * Calling conventions are plain AAPCS: floats in r0, doubles in r0:r1 (second in r2:r3),
 * the fixed-point shift n follows the value. rom_fsin returns cos in r1 as well, which
 * pico-sdk's sincosf relies on.
 */

#include <stdint.h>

double sin(double), cos(double), tan(double);
float sinf(float), cosf(float), tanf(float);
/* The __ieee754_* entry points skip newlib's errno-setting wrappers; edge cases are
 * handled here instead. */
double __ieee754_sqrt(double), __ieee754_exp(double), __ieee754_log(double);
double __ieee754_atan2(double, double);
float __ieee754_sqrtf(float), __ieee754_expf(float), __ieee754_logf(float);
float __ieee754_atan2f(float, float);

/* ---------------------------------------------------------------------------------- */
/* bit helpers                                                                         */
/* ---------------------------------------------------------------------------------- */

static inline float f_(uint32_t u) {
    union { uint32_t u; float f; } v = {.u = u};
    return v.f;
}
static inline uint32_t fu_(float f) {
    union { float f; uint32_t u; } v = {.f = f};
    return v.u;
}
static inline double d_(uint64_t u) {
    union { uint64_t u; double d; } v = {.u = u};
    return v.d;
}
static inline uint64_t du_(double d) {
    union { double d; uint64_t u; } v = {.d = d};
    return v.u;
}

#define F_SIGN 0x80000000u
#define F_EXP 0x7f800000u
#define F_INF 0x7f800000u
#define D_SIGN 0x8000000000000000ull
#define D_EXP 0x7ff0000000000000ull
#define D_INF 0x7ff0000000000000ull

/* Input normalisation: denormal -> signed zero, NaN -> signed infinity. */
static uint32_t fin(uint32_t u) {
    uint32_t e = u & F_EXP;
    if (e == 0) return u & F_SIGN;
    if (e == F_EXP) return u & (F_SIGN | F_EXP);
    return u;
}
static uint64_t din(uint64_t u) {
    uint64_t e = u & D_EXP;
    if (e == 0) return u & D_SIGN;
    if (e == D_EXP) return u & (D_SIGN | D_EXP);
    return u;
}
/* Output: denormal -> signed zero. */
static uint32_t fout(uint32_t u) {
    return (u & F_EXP) ? u : (u & F_SIGN);
}
static uint64_t dout(uint64_t u) {
    return (u & D_EXP) ? u : (u & D_SIGN);
}
static int fnan(uint32_t u) {
    return (u & ~F_SIGN) > F_INF;
}
static int dnan(uint64_t u) {
    return (u & ~D_SIGN) > D_INF;
}

/* ---------------------------------------------------------------------------------- */
/* float arithmetic                                                                    */
/* ---------------------------------------------------------------------------------- */

uint32_t rom_fadd(uint32_t a, uint32_t b) {
    uint32_t r = fu_(f_(fin(a)) + f_(fin(b)));
    return fnan(r) ? F_INF : fout(r);
}
uint32_t rom_fsub(uint32_t a, uint32_t b) {
    uint32_t r = fu_(f_(fin(a)) - f_(fin(b)));
    return fnan(r) ? F_INF : fout(r);
}
uint32_t rom_fmul(uint32_t a, uint32_t b) {
    uint32_t r = fu_(f_(fin(a)) * f_(fin(b)));
    return fnan(r) ? (F_INF | ((a ^ b) & F_SIGN)) : fout(r);
}
uint32_t rom_fdiv(uint32_t a, uint32_t b) {
    uint32_t r = fu_(f_(fin(a)) / f_(fin(b)));
    return fnan(r) ? (F_INF | ((a ^ b) & F_SIGN)) : fout(r);
}
uint32_t rom_fsqrt(uint32_t a) {
    a = fin(a);
    if (a & F_SIGN) return a == F_SIGN ? a : (F_SIGN | F_INF);
    return fout(fu_(__ieee754_sqrtf(f_(a))));
}

/* -1, 0 or 1 comparing the raw sign-magnitude encodings (+0 == -0). */
int rom_fcmp_fast(uint32_t a, uint32_t b) {
    if (((a | b) & ~F_SIGN) == 0) return 0;
    if ((a ^ b) & F_SIGN) return (a & F_SIGN) ? -1 : 1;
    int r = a == b ? 0 : (a < b ? -1 : 1);
    return (a & F_SIGN) ? -r : r;
}
/* As above after input normalisation (denormals equal zero, NaN equals infinity). */
int rom_fcmp(uint32_t a, uint32_t b) {
    return rom_fcmp_fast(fin(a), fin(b));
}

/* ---------------------------------------------------------------------------------- */
/* double arithmetic                                                                   */
/* ---------------------------------------------------------------------------------- */

uint64_t rom_dadd(uint64_t a, uint64_t b) {
    uint64_t r = du_(d_(din(a)) + d_(din(b)));
    return dnan(r) ? D_INF : dout(r);
}
uint64_t rom_dsub(uint64_t a, uint64_t b) {
    uint64_t r = du_(d_(din(a)) - d_(din(b)));
    return dnan(r) ? D_INF : dout(r);
}
uint64_t rom_dmul(uint64_t a, uint64_t b) {
    uint64_t r = du_(d_(din(a)) * d_(din(b)));
    return dnan(r) ? (D_INF | ((a ^ b) & D_SIGN)) : dout(r);
}
uint64_t rom_ddiv(uint64_t a, uint64_t b) {
    uint64_t r = du_(d_(din(a)) / d_(din(b)));
    return dnan(r) ? (D_INF | ((a ^ b) & D_SIGN)) : dout(r);
}
uint64_t rom_dsqrt(uint64_t a) {
    a = din(a);
    if (a & D_SIGN) return a == D_SIGN ? a : (D_SIGN | D_INF);
    return dout(du_(__ieee754_sqrt(d_(a))));
}

int rom_dcmp_fast(uint64_t a, uint64_t b) {
    if (((a | b) & ~D_SIGN) == 0) return 0;
    if ((a ^ b) & D_SIGN) return (a & D_SIGN) ? -1 : 1;
    int r = a == b ? 0 : (a < b ? -1 : 1);
    return (a & D_SIGN) ? -r : r;
}
int rom_dcmp(uint64_t a, uint64_t b) {
    return rom_dcmp_fast(din(a), din(b));
}

/* ---------------------------------------------------------------------------------- */
/* to-integer conversions: value = (-1)^neg * m * 2^sh, rounded towards -infinity      */
/* ---------------------------------------------------------------------------------- */

static int64_t fix_s64(int neg, uint64_t m, int sh) {
    uint64_t mag;
    int inexact = 0;
    if (m == 0) return 0;
    if (sh >= 0) {
        if (sh > 63 || (m >> (63 - sh)) != 0) return neg ? INT64_MIN : INT64_MAX;
        mag = m << sh;
    } else if (sh > -64) {
        mag = m >> -sh;
        inexact = (m & ((1ull << -sh) - 1)) != 0;
    } else {
        mag = 0;
        inexact = 1;
    }
    if (neg) return (int64_t)(0 - (mag + (uint64_t)inexact));
    return (int64_t)mag;
}

static uint64_t fix_u64(int neg, uint64_t m, int sh) {
    if (m == 0 || neg) return 0;
    if (sh >= 0) {
        if (sh > 63 || (sh > 0 && (m >> (64 - sh)) != 0)) return UINT64_MAX;
        return m << sh;
    }
    return sh > -64 ? m >> -sh : 0;
}

static int clamp_n(int n) {
    return n > 1024 ? 1024 : (n < -1024 ? -1024 : n);
}

/* Splits a normalised float into sign, mantissa and the shift for 2^n scaling.
 * Returns 0 for a finite value, 1 for an infinity. */
static int fsplit(uint32_t u, int n, int *neg, uint64_t *m, int *sh) {
    u = fin(u);
    uint32_t e = (u >> 23) & 0xff;
    *neg = (u >> 31) != 0;
    if (e == 0xff) return 1;
    *m = e ? ((u & 0x7fffff) | 0x800000) : 0;
    *sh = (int)e - 150 + clamp_n(n);
    return 0;
}
static int dsplit(uint64_t u, int n, int *neg, uint64_t *m, int *sh) {
    u = din(u);
    uint32_t e = (uint32_t)(u >> 52) & 0x7ff;
    *neg = (u >> 63) != 0;
    if (e == 0x7ff) return 1;
    *m = e ? ((u & 0xfffffffffffffull) | 0x10000000000000ull) : 0;
    *sh = (int)e - 1075 + clamp_n(n);
    return 0;
}

static int32_t sat32(int64_t v) {
    return v > INT32_MAX ? INT32_MAX : (v < INT32_MIN ? INT32_MIN : (int32_t)v);
}
static uint32_t satu32(uint64_t v) {
    return v > UINT32_MAX ? UINT32_MAX : (uint32_t)v;
}

int64_t rom_float2fix64(uint32_t a, int n) {
    int neg, sh;
    uint64_t m;
    if (fsplit(a, n, &neg, &m, &sh)) return neg ? INT64_MIN : INT64_MAX;
    return fix_s64(neg, m, sh);
}
uint64_t rom_float2ufix64(uint32_t a, int n) {
    int neg, sh;
    uint64_t m;
    if (fsplit(a, n, &neg, &m, &sh)) return neg ? 0 : UINT64_MAX;
    return fix_u64(neg, m, sh);
}
int64_t rom_float2int64(uint32_t a) {
    return rom_float2fix64(a, 0);
}
uint64_t rom_float2uint64(uint32_t a) {
    return rom_float2ufix64(a, 0);
}
int32_t rom_float2fix(uint32_t a, int n) {
    return sat32(rom_float2fix64(a, n));
}
uint32_t rom_float2ufix(uint32_t a, int n) {
    return satu32(rom_float2ufix64(a, n));
}
int32_t rom_float2int(uint32_t a) {
    return sat32(rom_float2fix64(a, 0));
}
uint32_t rom_float2uint(uint32_t a) {
    return satu32(rom_float2ufix64(a, 0));
}

int64_t rom_double2fix64(uint64_t a, int n) {
    int neg, sh;
    uint64_t m;
    if (dsplit(a, n, &neg, &m, &sh)) return neg ? INT64_MIN : INT64_MAX;
    return fix_s64(neg, m, sh);
}
uint64_t rom_double2ufix64(uint64_t a, int n) {
    int neg, sh;
    uint64_t m;
    if (dsplit(a, n, &neg, &m, &sh)) return neg ? 0 : UINT64_MAX;
    return fix_u64(neg, m, sh);
}
int64_t rom_double2int64(uint64_t a) {
    return rom_double2fix64(a, 0);
}
uint64_t rom_double2uint64(uint64_t a) {
    return rom_double2ufix64(a, 0);
}
int32_t rom_double2fix(uint64_t a, int n) {
    return sat32(rom_double2fix64(a, n));
}
uint32_t rom_double2ufix(uint64_t a, int n) {
    return satu32(rom_double2ufix64(a, n));
}
int32_t rom_double2int(uint64_t a) {
    return sat32(rom_double2fix64(a, 0));
}
uint32_t rom_double2uint(uint64_t a) {
    return satu32(rom_double2ufix64(a, 0));
}

/* ---------------------------------------------------------------------------------- */
/* from-integer conversions (round to nearest even), scaled by 2^-n                    */
/* ---------------------------------------------------------------------------------- */

static uint32_t fscale(uint32_t u, int k) {
    if ((u & ~F_SIGN) == 0) return u;
    int e = (int)((u >> 23) & 0xff) + clamp_n(k);
    if (e >= 0xff) return (u & F_SIGN) | F_INF;
    if (e <= 0) return u & F_SIGN;
    return (u & ~F_EXP) | ((uint32_t)e << 23);
}
static uint64_t dscale(uint64_t u, int k) {
    if ((u & ~D_SIGN) == 0) return u;
    int e = (int)((u >> 52) & 0x7ff) + clamp_n(k);
    if (e >= 0x7ff) return (u & D_SIGN) | D_INF;
    if (e <= 0) return u & D_SIGN;
    return (u & ~D_EXP) | ((uint64_t)e << 52);
}

uint32_t rom_int2float(int32_t v) {
    return fu_((float)v);
}
uint32_t rom_uint2float(uint32_t v) {
    return fu_((float)v);
}
uint32_t rom_fix2float(int32_t v, int n) {
    return fscale(fu_((float)v), -n);
}
uint32_t rom_ufix2float(uint32_t v, int n) {
    return fscale(fu_((float)v), -n);
}
uint32_t rom_int642float(int64_t v) {
    return fu_((float)v);
}
uint32_t rom_uint642float(uint64_t v) {
    return fu_((float)v);
}
uint32_t rom_fix642float(int64_t v, int n) {
    return fscale(fu_((float)v), -n);
}
uint32_t rom_ufix642float(uint64_t v, int n) {
    return fscale(fu_((float)v), -n);
}

uint64_t rom_int2double(int32_t v) {
    return du_((double)v);
}
uint64_t rom_uint2double(uint32_t v) {
    return du_((double)v);
}
uint64_t rom_fix2double(int32_t v, int n) {
    return dscale(du_((double)v), -n);
}
uint64_t rom_ufix2double(uint32_t v, int n) {
    return dscale(du_((double)v), -n);
}
uint64_t rom_int642double(int64_t v) {
    return du_((double)v);
}
uint64_t rom_uint642double(uint64_t v) {
    return du_((double)v);
}
uint64_t rom_fix642double(int64_t v, int n) {
    return dscale(du_((double)v), -n);
}
uint64_t rom_ufix642double(uint64_t v, int n) {
    return dscale(du_((double)v), -n);
}

uint64_t rom_float2double(uint32_t a) {
    return du_((double)f_(fin(a)));
}
uint32_t rom_double2float(uint64_t a) {
    return fout(fu_((float)d_(din(a))));
}

/* ---------------------------------------------------------------------------------- */
/* elementary functions                                                                */
/* ---------------------------------------------------------------------------------- */

uint32_t rom_fcos(uint32_t a) {
    return fout(fu_(cosf(f_(fin(a)))));
}
/* sin in r0 and cos in r1. */
uint64_t rom_fsin(uint32_t a) {
    float x = f_(fin(a));
    return ((uint64_t)fout(fu_(cosf(x))) << 32) | fout(fu_(sinf(x)));
}
uint32_t rom_ftan(uint32_t a) {
    return fout(fu_(tanf(f_(fin(a)))));
}
uint32_t rom_fexp(uint32_t a) {
    return fout(fu_(__ieee754_expf(f_(fin(a)))));
}
uint32_t rom_fln(uint32_t a) {
    a = fin(a);
    if ((a & F_SIGN) || a == 0) return F_SIGN | F_INF;
    return fout(fu_(__ieee754_logf(f_(a))));
}
/* atan2(y, x): y in r0, x in r1. */
uint32_t rom_fatan2(uint32_t y, uint32_t x) {
    return fout(fu_(__ieee754_atan2f(f_(fin(y)), f_(fin(x)))));
}

uint64_t rom_dcos(uint64_t a) {
    return dout(du_(cos(d_(din(a)))));
}
uint64_t rom_dsin(uint64_t a) {
    return dout(du_(sin(d_(din(a)))));
}
void rom_dsincos_c(uint64_t a, uint64_t *s, uint64_t *c) {
    double x = d_(din(a));
    *s = dout(du_(sin(x)));
    *c = dout(du_(cos(x)));
}
uint64_t rom_dtan(uint64_t a) {
    return dout(du_(tan(d_(din(a)))));
}
uint64_t rom_dexp(uint64_t a) {
    return dout(du_(__ieee754_exp(d_(din(a)))));
}
uint64_t rom_dln(uint64_t a) {
    a = din(a);
    if ((a & D_SIGN) || a == 0) return D_SIGN | D_INF;
    return dout(du_(__ieee754_log(d_(a))));
}
uint64_t rom_datan2(uint64_t y, uint64_t x) {
    return dout(du_(__ieee754_atan2(d_(din(y)), d_(din(x)))));
}
