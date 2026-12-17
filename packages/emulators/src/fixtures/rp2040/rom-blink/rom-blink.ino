// Cirku test fixture: boots on the Cirku RP2040 ROM, prints over Serial1 (UART0, GP0)
// and blinks the on-board LED (GP25).
// Build: arduino-cli compile --fqbn rp2040:rp2040:rpipico (arduino-pico 3.9.5)

int count = 0;

void setup() {
  Serial1.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial1.println("rom-blink boot");
}

void loop() {
  digitalWrite(LED_BUILTIN, count % 2 == 0 ? HIGH : LOW);
  Serial1.print("tick ");
  Serial1.println(count);
  count++;
  delay(20);
}
