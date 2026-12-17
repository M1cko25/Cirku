// Cirku test fixture (ESP8266 HAL, ADR-054): NodeMCU blink. D1 and the built-in LED (D4, active
// LOW) run in opposite phase every 100 ms.
// Build: node packages/esp32-hal/build.mjs blink.ino -o blink.wasm --esp8266
void setup() {
  pinMode(D1, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(D1, HIGH);
  digitalWrite(LED_BUILTIN, LOW);
  delay(100);
  digitalWrite(D1, LOW);
  digitalWrite(LED_BUILTIN, HIGH);
  delay(100);
}
