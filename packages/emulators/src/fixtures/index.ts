/**
 * Prebuilt ATmega328P Intel HEX test fixtures authored directly for Cirku (GPL-3.0-only).
 * Provenance: hand-assembled original AVR machine code verified against the Microchip AVR
 * Instruction Set Manual (DS40002198) and executed on avr8js at 16 MHz. No third-party binaries.
 */

/**
 * Blink PB5 (Arduino Uno/Nano D13) at ~1.00024 Hz (499.88 ms HIGH, 499.88 ms LOW @ 16 MHz).
 * Matches `blink-atmega328p.hex`.
 *
 * Disassembly (word address : opcode : instruction):
 *   0x0000 : 0xE200 : LDI  R16, 0x20    ; PB5 bit mask
 *   0x0001 : 0xB904 : OUT  0x04, R16    ; DDRB = 0x20 (PB5 output)
 *   0x0002 : 0xE010 : LDI  R17, 0x00    ; initial PORTB value
 *   0x0003 : 0x2710 : EOR  R17, R16     ; loop: toggle bit 5
 *   0x0004 : 0xB915 : OUT  0x05, R17    ; PORTB = R17
 *   0x0005 : 0xE229 : LDI  R18, 41      ; outer delay count
 *   0x0006 : 0xEF3E : LDI  R19, 254     ; d1: middle delay count
 *   0x0007 : 0xEF4F : LDI  R20, 255     ; d2: inner delay count
 *   0x0008 : 0x954A : DEC  R20          ; d3: 1 cycle
 *   0x0009 : 0xF7F1 : BRNE d3           ; 2 cycles taken -> 764 cycles
 *   0x000A : 0x953A : DEC  R19
 *   0x000B : 0xF7D9 : BRNE d2           ; -> 195,071 cycles
 *   0x000C : 0x952A : DEC  R18
 *   0x000D : 0xF7C1 : BRNE d1           ; -> 7,998,074 cycles
 *   0x000E : 0xCFF4 : RJMP loop         ; total half-period = 7,998,079 cycles ≈ 499.88 ms
 */
export const BLINK_ATMEGA328P_HEX = [
  ':1000000000E204B910E0102715B929E23EEF4FEFE6',
  ':0E0010004A95F1F73A95D9F72A95C1F7F4CF42',
  ':00000001FF',
].join('\n')

/**
 * Transmit "hello\n" over ATmega328P USART0 at 9600 baud 8N1 (UBRR0 = 103 @ 16 MHz), then halt.
 * Matches `serial-hello-atmega328p.hex`.
 *
 * Disassembly (word address : opcodes : instruction):
 *   0x0000 : 0xE000        : LDI  R16, 0x00
 *   0x0001 : 0x9300 0x00C5 : STS  UBRR0H, R16   ; 0
 *   0x0003 : 0xE607        : LDI  R16, 103
 *   0x0004 : 0x9300 0x00C4 : STS  UBRR0L, R16   ; 9600 baud @ 16 MHz
 *   0x0006 : 0xE006        : LDI  R16, 0x06
 *   0x0007 : 0x9300 0x00C2 : STS  UCSR0C, R16   ; 8N1
 *   0x0009 : 0xE108        : LDI  R16, 0x18
 *   0x000A : 0x9300 0x00C1 : STS  UCSR0B, R16   ; RXEN0 | TXEN0
 *   0x000C : 0xE3E2        : LDI  R30, 0x32     ; Z low -> msg byte addr 0x0032
 *   0x000D : 0xE0F0        : LDI  R31, 0x00     ; Z high
 *   0x000E : 0x9105        : LPM  R16, Z+       ; next_char: load byte from flash
 *   0x000F : 0x3000        : CPI  R16, 0x00
 *   0x0010 : 0xF039        : BREQ done
 *   0x0011 : 0x9110 0x00C0 : LDS  R17, UCSR0A   ; wait_udre
 *   0x0013 : 0xFF15        : SBRS R17, 5        ; skip if UDRE0 set
 *   0x0014 : 0xCFFC        : RJMP wait_udre
 *   0x0015 : 0x9300 0x00C6 : STS  UDR0, R16     ; transmit byte
 *   0x0017 : 0xCFF6        : RJMP next_char
 *   0x0018 : 0xCFFF        : RJMP done          ; done: halt
 *   0x0019..0x001C         : .db  "hello\n", 0, 0
 */
export const SERIAL_HELLO_ATMEGA328P_HEX = [
  ':1000000000E00093C50007E60093C40006E00093FB',
  ':10001000C20008E10093C100E2E3F0E00591003086',
  ':1000200039F01091C00015FFFCCF0093C600F6CF49',
  ':0A003000FFCF68656C6C6F0A0000DA',
  ':00000001FF',
].join('\n')
