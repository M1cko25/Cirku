// 1 kHz square wave on D8 (PB0), as tone(8, 1000) makes it: toggled every 500 us.
// avr-gcc -mmcu=atmega328p -DF_CPU=16000000UL -Os buzzer-uno.c -o buzzer-uno.elf
// avr-objcopy -O ihex -R .eeprom buzzer-uno.elf ../buzzer-uno.hex
#include <avr/io.h>
#include <util/delay.h>

int main(void) {
  DDRB |= _BV(PB0);
  for (;;) {
    PINB = _BV(PB0);
    _delay_us(500);
  }
}
