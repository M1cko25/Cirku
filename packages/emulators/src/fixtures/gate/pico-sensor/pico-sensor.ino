// Cirku Phase 5 exit-gate fixture (Pico): sends a JSON reading of GP26 (ADC0) over Serial1
// (UART0, TX = GP0) every 600 ms; a Raspberry Pi reads it on /dev/serial0 and forwards it.
int n = 0;

void setup() {
  Serial1.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, n % 2);
  Serial1.print("{\"n\":");
  Serial1.print(n++);
  Serial1.print(",\"adc\":");
  Serial1.print(analogRead(26));
  Serial1.println("}");
  delay(600);
}
