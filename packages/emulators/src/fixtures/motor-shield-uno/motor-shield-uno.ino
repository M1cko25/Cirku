// L293D motor shield on an Uno, driven the way the AFMotor library does it: the directions go
// through the 74HC595 (latch D12, clock D4, enable D7, data D8), the speed is PWM on D11 (M1).
// M1 runs forward for 100 ms, then backward for 100 ms, and so on.
#define MOTORLATCH 12
#define MOTORCLK 4
#define MOTORENABLE 7
#define MOTORDATA 8
#define MOTOR1_A 2
#define MOTOR1_B 3
#define MOTOR1_PWM 11

uint8_t latch_state = 0;

void latch_tx() {
  digitalWrite(MOTORLATCH, LOW);
  digitalWrite(MOTORDATA, LOW);
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(MOTORCLK, LOW);
    if (latch_state & (1 << (7 - i))) {
      digitalWrite(MOTORDATA, HIGH);
    } else {
      digitalWrite(MOTORDATA, LOW);
    }
    digitalWrite(MOTORCLK, HIGH);
  }
  digitalWrite(MOTORLATCH, HIGH);
}

void run(bool forward, uint8_t speed) {
  analogWrite(MOTOR1_PWM, speed);
  latch_state &= ~(1 << MOTOR1_A) & ~(1 << MOTOR1_B);
  latch_state |= forward ? (1 << MOTOR1_A) : (1 << MOTOR1_B);
  latch_tx();
}

void setup() {
  pinMode(MOTORLATCH, OUTPUT);
  pinMode(MOTORENABLE, OUTPUT);
  pinMode(MOTORDATA, OUTPUT);
  pinMode(MOTORCLK, OUTPUT);
  pinMode(MOTOR1_PWM, OUTPUT);
  latch_state = 0;
  latch_tx();
  digitalWrite(MOTORENABLE, LOW);
}

void loop() {
  run(true, 200);
  delay(100);
  run(false, 200);
  delay(100);
}
