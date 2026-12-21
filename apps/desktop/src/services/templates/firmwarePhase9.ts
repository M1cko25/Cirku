/*
 * Firmware of the Phase 9 starter templates (step 9.16): shields, base boards, HATs and cameras.
 * Same rule as `firmware.ts`: one source for the project files and for the prebuilt test binaries
 * (`node tools/templates/build-fixtures.mjs` writes `packages/emulators/src/fixtures/templates/`).
 * `String.raw` keeps the `\r\n` and `\"` of the C and Python sources as typed.
 */

export const SENSOR_SHIELD_SERVO_UNO = String.raw`// Sensor shield + servo: the servo plugs into the D9 G-V-S header and sweeps 0 to 180 degrees.
// The shield only passes the pins through, so the code is the same as on a bare Uno.
#include <Servo.h>

Servo servo;
int angle = 0;
int step = 5;

void setup() {
  Serial.begin(9600);
  servo.attach(9);
}

void loop() {
  servo.write(angle);
  Serial.print("angle ");
  Serial.println(angle);
  angle += step;
  if (angle >= 180 || angle <= 0) step = -step;
  delay(30);
}
`

export const LCD_MENU_UNO = String.raw`// LCD keypad shield menu: UP and DOWN move through the items, SELECT switches the item on or off.
// The keys share A0 through a resistor ladder (the usual analogRead thresholds).
#include <LiquidCrystal.h>

LiquidCrystal lcd(8, 9, 4, 5, 6, 7);

const char *items[] = {"Lamp", "Fan", "Alarm"};
const int COUNT = 3;
bool on[COUNT] = {false, false, false};
int current = 0;
int lastKey = -1;

// 0 RIGHT, 1 UP, 2 DOWN, 3 LEFT, 4 SELECT, -1 none
int readKey() {
  int v = analogRead(A0);
  if (v < 50) return 0;
  if (v < 180) return 1;
  if (v < 330) return 2;
  if (v < 520) return 3;
  if (v < 800) return 4;
  return -1;
}

void draw() {
  lcd.setCursor(0, 0);
  lcd.print("> ");
  lcd.print(items[current]);
  lcd.print(": ");
  lcd.print(on[current] ? "ON " : "OFF");
  lcd.print("     ");
  lcd.setCursor(0, 1);
  lcd.print("UP/DOWN  SELECT ");
}

void setup() {
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);  // backlight
  lcd.begin(16, 2);
  draw();
}

void loop() {
  int key = readKey();
  if (key != lastKey) {
    lastKey = key;
    if (key == 1) current = (current + COUNT - 1) % COUNT;
    if (key == 2) current = (current + 1) % COUNT;
    if (key == 4) on[current] = !on[current];
    if (key >= 0) draw();
  }
  delay(20);
}
`

export const MOTOR_CAR_UNO = String.raw`// Motor shield car: two TT motors (M1 left, M2 right) driven the way the AFMotor library does it:
// the directions go through the shield's 74HC595 (latch D12, clock D4, enable D7, data D8),
// the speed is PWM (M1 on D11, M2 on D3). The car drives forward, turns right, and repeats.
#define MOTORLATCH 12
#define MOTORCLK 4
#define MOTORENABLE 7
#define MOTORDATA 8
#define MOTOR1_A 2
#define MOTOR1_B 3
#define MOTOR2_A 1
#define MOTOR2_B 4
#define MOTOR1_PWM 11
#define MOTOR2_PWM 3

uint8_t latch_state = 0;

void latch_tx() {
  digitalWrite(MOTORLATCH, LOW);
  digitalWrite(MOTORDATA, LOW);
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(MOTORCLK, LOW);
    digitalWrite(MOTORDATA, (latch_state & (1 << (7 - i))) ? HIGH : LOW);
    digitalWrite(MOTORCLK, HIGH);
  }
  digitalWrite(MOTORLATCH, HIGH);
}

// dir: 1 forward, -1 backward, 0 stop
void drive(int left, int right, uint8_t speed) {
  latch_state &= ~((1 << MOTOR1_A) | (1 << MOTOR1_B) | (1 << MOTOR2_A) | (1 << MOTOR2_B));
  if (left > 0) latch_state |= 1 << MOTOR1_A;
  if (left < 0) latch_state |= 1 << MOTOR1_B;
  if (right > 0) latch_state |= 1 << MOTOR2_A;
  if (right < 0) latch_state |= 1 << MOTOR2_B;
  analogWrite(MOTOR1_PWM, left == 0 ? 0 : speed);
  analogWrite(MOTOR2_PWM, right == 0 ? 0 : speed);
  latch_tx();
}

void setup() {
  Serial.begin(9600);
  pinMode(MOTORLATCH, OUTPUT);
  pinMode(MOTORENABLE, OUTPUT);
  pinMode(MOTORDATA, OUTPUT);
  pinMode(MOTORCLK, OUTPUT);
  pinMode(MOTOR1_PWM, OUTPUT);
  pinMode(MOTOR2_PWM, OUTPUT);
  latch_state = 0;
  latch_tx();
  digitalWrite(MOTORENABLE, LOW);
}

void loop() {
  Serial.println("forward");
  drive(1, 1, 220);
  delay(1500);
  Serial.println("turn right");
  drive(1, -1, 200);
  delay(600);
  Serial.println("stop");
  drive(0, 0, 0);
  delay(500);
}
`

export const ETHERNET_DHT_UNO = String.raw`// Ethernet web server with a DHT22: the shield stack is Uno + Ethernet shield + sensor shield.
// The DHT22 sits on the D2 G-V-S header of the sensor shield (the Ethernet shield uses D10-D13).
// Open the address printed on Serial in the virtual browser: the page shows the reading.
#include <SPI.h>
#include <Ethernet.h>
#include <DHT.h>

DHT dht(2, DHT22);
byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0xED};
EthernetServer server(80);
float temperature = 0;
float humidity = 0;
unsigned long lastRead = 0;

void readSensor() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) temperature = t;
  if (!isnan(h)) humidity = h;
  Serial.print("temp ");
  Serial.println(temperature, 1);
}

void setup() {
  Serial.begin(9600);
  dht.begin();
  if (Ethernet.begin(mac, 4000, 1000) == 0) {
    Serial.println("DHCP failed");
    for (;;) {}
  }
  server.begin();
  Serial.print("IP ");
  Serial.println(Ethernet.localIP());
  readSensor();
  lastRead = millis();
}

void loop() {
  if (millis() - lastRead >= 2500) {
    lastRead = millis();
    readSensor();
  }
  EthernetClient client = server.available();
  if (!client) return;
  boolean blank = true;
  while (client.connected()) {
    if (!client.available()) continue;
    char c = client.read();
    if (c == '\n' && blank) {
      client.println("HTTP/1.1 200 OK");
      client.println("Content-Type: text/html");
      client.println("Connection: close");
      client.println();
      client.print("<html><body><h1>Room reading</h1><p>Temperature: ");
      client.print(temperature, 1);
      client.print(" C</p><p>Humidity: ");
      client.print(humidity, 1);
      client.println(" %</p></body></html>");
      break;
    }
    if (c == '\n') blank = true;
    else if (c != '\r') blank = false;
  }
  delay(1);
  client.stop();
}
`

export const ESP32_PUMP_SERVO = String.raw`// ESP32 on a 12 V base board: a relay switches the pump from the 12 V supply and a servo sweeps.
// Relay on the RX2 header (GPIO16), servo on the D4 header (GPIO4); both take 5 V from the base.
// The ESP32 core here has no hardware timers, so the 50 Hz servo pulse is made in loop().
const int SERVO_PIN = 4;
const int RELAY_PIN = 16;

unsigned long frame = 0;
bool pumpOn = false;

void setup() {
  Serial.begin(115200);
  pinMode(SERVO_PIN, OUTPUT);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, LOW);
}

void loop() {
  // servo: 0 -> 180 -> 0 degrees over 200 frames (about 4 s)
  int phase = frame % 200;
  int angle = phase < 100 ? phase * 180 / 100 : (200 - phase) * 180 / 100;
  digitalWrite(SERVO_PIN, HIGH);
  delayMicroseconds(500 + (unsigned long)angle * 1900 / 180);
  digitalWrite(SERVO_PIN, LOW);

  // pump: 3 s on, 3 s off
  bool want = (frame / 150) % 2 == 0;
  if (want != pumpOn) {
    pumpOn = want;
    digitalWrite(RELAY_PIN, pumpOn ? HIGH : LOW);
    Serial.println(pumpOn ? "pump ON" : "pump OFF");
  }
  frame++;
  delay(18);
}
`

export const SENSE_HAT_WEATHER_PI = String.raw`# Weather display: the Sense HAT shows the room temperature, one digit at a time, on its LED matrix.
# The readings follow the room: change the temperature in the Environment panel and the display follows.
from sense_hat import SenseHat
import time

sense = SenseHat()
sense.clear()

while True:
    t = round(sense.get_temperature())
    print("Room temperature:", t, "C, humidity:", round(sense.get_humidity()), "%")
    for digit in str(t):
        sense.show_letter(digit, [255, 0, 0])
        time.sleep(0.6)
    sense.clear()
    time.sleep(0.4)
`

export const ESP32_CAM_STREAM = String.raw`// ESP32-CAM streaming server in the style of Arduino's "CameraWebServer" example.
//   /         a page with the live picture
//   /stream   MJPEG (multipart/x-mixed-replace): open it in the virtual browser
//   /capture  one JPEG
// The camera needs the AI-Thinker pin map below: with another map the sensor is not found (0x105).
#include <WiFi.h>
#include <WebServer.h>
#include "esp_camera.h"

#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27
#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5
#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22

const char *ssid = "Home";
const char *password = "secret";

WebServer server(80);

void handleRoot() {
  server.send(200, "text/html",
              "<html><body><h1>ESP32-CAM</h1><img src=\"/stream\"></body></html>");
}

void handleCapture() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    server.send(500, "text/plain", "Camera capture failed");
    return;
  }
  char extra[48];
  snprintf(extra, sizeof(extra), "Content-Length: %u\r\n", (unsigned)fb->len);
  server.sendStreamHeaders(200, "image/jpeg", extra);
  server.client().write(fb->buf, fb->len);
  esp_camera_fb_return(fb);
}

void handleStream() {
  server.sendStreamHeaders(200, "multipart/x-mixed-replace; boundary=frame");
  WiFiClient &client = server.client();
  while (client.connected()) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) break;
    char head[96];
    int n = snprintf(head, sizeof(head),
                     "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",
                     (unsigned)fb->len);
    size_t sent = client.write((const uint8_t *)head, n);
    sent += client.write(fb->buf, fb->len);
    sent += client.write((const uint8_t *)"\r\n", 2);
    esp_camera_fb_return(fb);
    if (sent == 0) break;  // the viewer went away
  }
}

void setup() {
  Serial.begin(115200);
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed with error 0x%x\n", err);
    return;
  }

  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.print("Camera Ready! Use http://");
  Serial.print(WiFi.localIP());
  Serial.println(" to connect");

  server.on("/", handleRoot);
  server.on("/capture", handleCapture);
  server.on("/stream", handleStream);
  server.begin();
}

void loop() {
  server.handleClient();
  delay(2);
}
`

export const PI_CAMERA_MOTION = String.raw`# Motion detector: the Pi Camera looks at the room, OpenCV compares each picture with the last one
# and reports where something moved (the walking person). OpenCV downloads on first use.
import time
import cv2
from picamera2 import Picamera2

cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"format": "RGB888", "size": (320, 240)}))
cam.start()
frame = cam.capture_array()
print("camera ready", frame.shape)
previous = None
events = 0
while True:
    frame = cam.capture_array()
    gray = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)[:225], (5, 5), 0)
    if previous is not None:
        _, mask = cv2.threshold(cv2.absdiff(previous, gray), 25, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(cv2.dilate(mask, None, iterations=2), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        big = [c for c in contours if cv2.contourArea(c) > 150]
        if big:
            events += 1
            x, y, w, h = cv2.boundingRect(max(big, key=cv2.contourArea))
            print("MOTION person at x=%d" % x)
    previous = gray
    time.sleep(1.0)
`
