// MQ-135 (AO on A0, DO on D2) and an IR obstacle sensor (OUT on D3): one line every 100 ms.
void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  pinMode(3, INPUT);
}

void loop() {
  Serial.print("ao ");
  Serial.print(analogRead(A0));
  Serial.print(" do ");
  Serial.print(digitalRead(2));
  Serial.print(" ir ");
  Serial.println(digitalRead(3));
  delay(100);
}
