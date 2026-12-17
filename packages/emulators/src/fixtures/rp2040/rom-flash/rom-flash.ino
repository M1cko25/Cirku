// Cirku test fixture: EEPROM.commit() erases and programs a flash sector through the boot
// ROM's flash_range_erase / flash_range_program, then reads it back through XIP.
// Build: arduino-cli compile --fqbn rp2040:rp2040:rpipico (arduino-pico 3.9.5)

#include <EEPROM.h>

extern "C" uint8_t _EEPROM_start;

void setup() {
  Serial1.begin(115200);
  Serial1.println("rom-flash begin");
  EEPROM.begin(256);
  for (int i = 0; i < 16; i++) EEPROM.write(i, (uint8_t)(0xA0 + i));
  bool ok = EEPROM.commit();
  const volatile uint8_t *flash = &_EEPROM_start;
  Serial1.printf("commit=%d\n", ok ? 1 : 0);
  Serial1.printf("offset=%08lx\n", (unsigned long)((uintptr_t)flash - XIP_BASE));
  Serial1.print("data=");
  for (int i = 0; i < 18; i++) Serial1.printf("%02x", flash[i]);
  Serial1.println();
  Serial1.println("END");
}

void loop() {
  delay(1000);
}
