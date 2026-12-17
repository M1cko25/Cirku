// Cirku test fixture: exercises the float/double paths that pico-sdk routes through the
// boot ROM tables (arithmetic, compares, conversions, sqrt/sin/cos/tan/exp/log/atan2,
// sincos) and prints "key=value" lines over Serial1 (UART0, GP0). Values are raw IEEE bits
// in hex unless the key says otherwise. The inputs are volatile so nothing is folded at
// compile time.
// Build: arduino-cli compile --fqbn rp2040:rp2040:rpipico (arduino-pico 3.9.5)

#include <math.h>

// GNU extensions provided by pico-sdk (pico_float / pico_double)
extern "C" void sincosf(float x, float *s, float *c);
extern "C" void sincos(double x, double *s, double *c);

volatile float fa = 1.1f, fb = -2.75f, fc = 3.0f, fz = 0.0f, fneg = -1.5f;
volatile float fbig = 3e9f, fnbig = -3e9f, fhuge = 1e20f, fnan = NAN, finf = INFINITY;
volatile float fang = 0.7f, fsmall = 1e-30f;
volatile double da = 1.1, db = -2.75, dc = 3.0, dz = 0.0, dneg = -1.5;
volatile double dbig = 3e9, dnbig = -3e9, dhuge = 1e20, dnan = NAN, dang = 0.7, dlarge = 5e9;
volatile int32_t ia = -123456789;
volatile uint32_t ua = 0xffffffffu;
volatile int64_t la = -1234567890123456789LL;
volatile uint64_t ula = 0xfedcba9876543210ULL;

static uint32_t fbits(float f) {
  uint32_t u;
  memcpy(&u, &f, 4);
  return u;
}
static uint64_t dbits(double d) {
  uint64_t u;
  memcpy(&u, &d, 8);
  return u;
}
static void pf(const char *k, float v) {
  Serial1.printf("%s=%08lx\n", k, (unsigned long)fbits(v));
}
static void pd(const char *k, double v) {
  uint64_t u = dbits(v);
  Serial1.printf("%s=%08lx%08lx\n", k, (unsigned long)(u >> 32), (unsigned long)u);
}
static void pi(const char *k, long long v) {
  Serial1.printf("%s=%lld\n", k, v);
}
static void pu(const char *k, unsigned long long v) {
  Serial1.printf("%s=%llu\n", k, v);
}

void setup() {
  Serial1.begin(115200);
  Serial1.println("rom-float begin");

  // float arithmetic
  pf("fadd", fa + fb);
  pf("fsub", fa - fb);
  pf("fmul", fa * fb);
  pf("fdiv", fa / fb);
  pf("fsqrt", sqrtf(fc));
  pf("fsqrtneg", sqrtf(fneg));
  pf("fdivzero", fa / fz);
  pf("fzerozero", fz / fz);
  pf("fnanadd", fnan + fa);
  pf("finfsub", finf - finf);
  pf("fsmallmul", fsmall * fsmall);
  // float compares (NaN aware: implemented by pico-sdk on top of the ROM)
  pi("flt", fa < fb);
  pi("fgt", fa > fb);
  pi("fle", fa <= fa);
  pi("fge", fb >= fa);
  pi("feq", fa == fa);
  pi("fne", fa != fb);
  pi("fnanlt", fnan < fa);
  pi("fnangt", fnan > fa);
  pi("fnaneq", fnan == fnan);
  pi("fnanne", fnan != fnan);
  pi("fisnan", isnan(fnan));
  pi("fisinf", isinf(finf));
  // float conversions
  pi("f2i", (int32_t)fb);
  pi("f2ineg", (int32_t)fneg);
  pi("f2ibig", (int32_t)fbig);
  pi("f2inbig", (int32_t)fnbig);
  pu("f2u", (uint32_t)fbig);
  pu("f2uneg", (uint32_t)fneg);
  pu("f2uhuge", (uint32_t)fhuge);
  pi("f2l", (int64_t)fnbig);
  pi("f2lneg", (int64_t)fb);
  pi("f2lhuge", (int64_t)fhuge);
  pi("f2lnhuge", (int64_t)(-fhuge));
  pu("f2ul", (uint64_t)fhuge);
  pu("f2ulneg", (uint64_t)fneg);
  pf("i2f", (float)ia);
  pf("u2f", (float)ua);
  pf("l2f", (float)la);
  pf("ul2f", (float)ula);
  pd("f2d", (double)fa);
  // float functions
  pf("fsin", sinf(fang));
  pf("fcos", cosf(fang));
  pf("ftan", tanf(fang));
  pf("fexp", expf(fang));
  pf("flog", logf(fc));
  pf("fatan2", atan2f(fa, fb));
  float s, c;
  sincosf(fang, &s, &c);
  pf("fsincos_s", s);
  pf("fsincos_c", c);
  pf("fsinbig", sinf(fang + 1000.0f));

  // double arithmetic
  pd("dadd", da + db);
  pd("dsub", da - db);
  pd("dmul", da * db);
  pd("ddiv", da / db);
  pd("dsqrt", sqrt(dc));
  pd("dsqrtneg", sqrt(dneg));
  pd("ddivzero", da / dz);
  pd("dzerozero", dz / dz);
  // double compares
  pi("dlt", da < db);
  pi("dgt", da > db);
  pi("dle", da <= da);
  pi("dge", db >= da);
  pi("deq", da == da);
  pi("dnanlt", dnan < da);
  pi("dnangt", dnan > da);
  pi("dnaneq", dnan == dnan);
  pi("dnanne", dnan != dnan);
  // double conversions
  pi("d2i", (int32_t)db);
  pi("d2ibig", (int32_t)dbig);
  pi("d2inbig", (int32_t)dnbig);
  pu("d2u", (uint32_t)dbig);
  pu("d2uneg", (uint32_t)dneg);
  pu("d2ularge", (uint32_t)dlarge);
  pi("d2l", (int64_t)dnbig);
  pi("d2lneg", (int64_t)db);
  pi("d2lhuge", (int64_t)dhuge);
  pi("d2lnhuge", (int64_t)(-dhuge));
  pu("d2ul", (uint64_t)dlarge);
  pu("d2ulneg", (uint64_t)dneg);
  pd("i2d", (double)ia);
  pd("u2d", (double)ua);
  pd("l2d", (double)la);
  pd("ul2d", (double)ula);
  pf("d2f", (float)da);
  // double functions
  pd("dsin", sin(dang));
  pd("dcos", cos(dang));
  pd("dtan", tan(dang));
  pd("dexp", exp(dang));
  pd("dlog", log(dc));
  pd("datan2", atan2(da, db));
  double ds, dcs;
  sincos(dang, &ds, &dcs);
  pd("dsincos_s", ds);
  pd("dsincos_c", dcs);
  pd("dsinbig", sin(dang + 5000.0));

  // formatted output
  Serial1.printf("printf_f=%f\n", fa);
  Serial1.printf("printf_neg=%.3f\n", fb);
  Serial1.printf("printf_d=%.6f\n", da * 1000.0);
  Serial1.printf("printf_e=%e\n", dhuge);
  Serial1.print("string_f=");
  Serial1.println(String(fb));
  Serial1.print("string_f4=");
  Serial1.println(String(fa * fc, 4));
  Serial1.print("string_d=");
  Serial1.println(String(db * 1000.0, 3));
  Serial1.print("print_f=");
  Serial1.println(fang, 5);

  Serial1.println("END");
}

void loop() {
  delay(1000);
}
