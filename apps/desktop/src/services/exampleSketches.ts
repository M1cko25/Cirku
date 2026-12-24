/** Sketches of the projects in `exampleProjects.ts`. Strings only: tools/templates/build-fixtures.mjs reads them. */

export const NIGHT_LIGHT = `// A lamp that turns on when the room gets dark.
const int LIGHT_PIN = A0;  // light sensor: more light, higher number
const int LAMP_PIN = 9;    // LED through a resistor

// Two levels, so the lamp does not flicker at dusk.
const int DARK = 500;
const int BRIGHT = 700;

bool lampOn = false;

void setup() {
  Serial.begin(9600);
  pinMode(LAMP_PIN, OUTPUT);
}

void loop() {
  int light = analogRead(LIGHT_PIN);
  if (light < DARK) lampOn = true;
  if (light > BRIGHT) lampOn = false;
  digitalWrite(LAMP_PIN, lampOn ? HIGH : LOW);

  Serial.print("light ");
  Serial.print(light);
  Serial.println(lampOn ? "  lamp on" : "  lamp off");
  delay(500);
}
`

export const TRAFFIC_LIGHT = `// A traffic light with a button for people who want to cross.
const int RED = 11;
const int YELLOW = 10;
const int GREEN = 9;
const int BUTTON = 2;  // to ground, so pressed reads LOW

void show(int pin, const char* name) {
  digitalWrite(RED, pin == RED);
  digitalWrite(YELLOW, pin == YELLOW);
  digitalWrite(GREEN, pin == GREEN);
  Serial.println(name);
}

void setup() {
  Serial.begin(9600);
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
  delay(10);  // let the button pin settle before the first read
}

void loop() {
  show(GREEN, "green: cars drive");
  unsigned long start = millis();
  bool asked = false;
  // Green lasts 10 seconds. A press ends it early, but never before 3 seconds.
  while (millis() - start < (asked ? 3000UL : 10000UL)) {
    if (!asked && digitalRead(BUTTON) == LOW) {
      asked = true;
      Serial.println("button pressed");
    }
  }
  show(YELLOW, "yellow: slow down");
  delay(1500);
  show(RED, "red: people cross");
  delay(5000);
}
`

export const TANK_REFILL = `// Keeps a leaking water tank full.
const int LEVEL_PIN = A0;  // water level strip: deeper water, higher number
const int PUMP_PIN = 7;    // relay that switches the pump

// Two levels, so the pump does not switch on and off all the time.
const int LOW_WATER = 250;
const int FULL = 380;

bool pumping = false;

void setup() {
  Serial.begin(9600);
  pinMode(PUMP_PIN, OUTPUT);
}

void loop() {
  int level = analogRead(LEVEL_PIN);
  if (level < LOW_WATER) pumping = true;
  if (level > FULL) pumping = false;
  digitalWrite(PUMP_PIN, pumping ? HIGH : LOW);

  Serial.print("level ");
  Serial.print(level);
  Serial.println(pumping ? "  pump on" : "  pump off");
  delay(500);
}
`
