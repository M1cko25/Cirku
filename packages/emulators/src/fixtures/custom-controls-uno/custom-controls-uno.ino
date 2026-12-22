// Test sketch for custom controls: a 4x3 matrix keypad on D2-D8 and a joystick on A0, A1 and D9.
// Prints "key 5" when a key goes down, "joy 512 512" when the stick moves, "click" on its button.
const char KEYS[4][3] = {{'1', '2', '3'}, {'4', '5', '6'}, {'7', '8', '9'}, {'*', '0', '#'}};
const byte ROWS[4] = {2, 3, 4, 5};
const byte COLS[3] = {6, 7, 8};
char lastKey = 0;
int lastX = -100;
int lastY = -100;
bool lastSw = false;

char scan() {
  char hit = 0;
  for (byte r = 0; r < 4; r++) {
    pinMode(ROWS[r], OUTPUT);
    digitalWrite(ROWS[r], LOW);
    delayMicroseconds(10);
    for (byte c = 0; c < 3; c++) {
      if (digitalRead(COLS[c]) == LOW) hit = KEYS[r][c];
    }
    pinMode(ROWS[r], INPUT_PULLUP);
  }
  return hit;
}

void setup() {
  Serial.begin(115200);
  for (byte r = 0; r < 4; r++) pinMode(ROWS[r], INPUT_PULLUP);
  for (byte c = 0; c < 3; c++) pinMode(COLS[c], INPUT_PULLUP);
  pinMode(9, INPUT_PULLUP);
  Serial.println("ready");
}

void loop() {
  delay(5);
  char key = scan();
  if (key && key != lastKey) {
    Serial.print("key ");
    Serial.println(key);
  }
  lastKey = key;

  int x = analogRead(A0);
  int y = analogRead(A1);
  if (abs(x - lastX) > 8 || abs(y - lastY) > 8) {
    Serial.print("joy ");
    Serial.print(x);
    Serial.print(' ');
    Serial.println(y);
    lastX = x;
    lastY = y;
  }

  bool sw = digitalRead(9) == LOW;
  if (sw && !lastSw) Serial.println("click");
  lastSw = sw;
}
