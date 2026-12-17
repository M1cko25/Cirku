// Cirku ESP32 / ESP8266 HAL implementation (ADR-046, ADR-054; -DCIRKU_ESP8266 selects the ESP8266). Compiled together with the user's sketch.
// SPDX-License-Identifier: GPL-3.0-only
#include <Arduino.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <Wire.h>

HardwareSerial Serial(0);
HardwareSerial Serial1(1);
HardwareSerial Serial2(2);
WiFiClass WiFi;
TwoWire Wire;
EspClass ESP;

// ------------------------------------------------------------------------------ core

extern "C" {

void pinMode(uint8_t pin, uint8_t mode) { cirku_pin_mode(pin, mode); }
void digitalWrite(uint8_t pin, uint8_t value) { cirku_digital_write(pin, value ? 1 : 0); }
int digitalRead(uint8_t pin) { return cirku_digital_read(pin); }

static uint8_t g_adc_bits = ADC_BITS_DEFAULT;
uint16_t analogRead(uint8_t pin) {
  int32_t v = cirku_analog_read(pin); // 12-bit
  return (uint16_t)(g_adc_bits >= 12 ? v << (g_adc_bits - 12) : v >> (12 - g_adc_bits));
}
uint32_t analogReadMilliVolts(uint8_t pin) {
  return (uint32_t)((cirku_analog_read(pin) * 3300L) / 4095L);
}
void analogReadResolution(uint8_t bits) { g_adc_bits = bits < 9 ? 9 : (bits > 16 ? 16 : bits); }
// No per-cycle PWM in the HAL: the pin is high while the duty is at least half.
void analogWrite(uint8_t pin, int value) {
  cirku_pin_mode(pin, OUTPUT);
  cirku_digital_write(pin, value >= (PWMRANGE + 1) / 2 ? 1 : 0);
}

unsigned long micros(void) { return (unsigned long)cirku_micros(); }
unsigned long millis(void) { return (unsigned long)(cirku_micros() / 1000); }
void delay(uint32_t ms) { cirku_sleep_us((int64_t)ms * 1000); }
void delayMicroseconds(uint32_t us) { cirku_sleep_us(us); }
void yield(void) { cirku_sleep_us(0); }

long map(long x, long in_min, long in_max, long out_min, long out_max) {
  if (in_max == in_min) return out_min;
  return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min;
}

// xorshift32, seeded from the scene seed so runs repeat.
static uint32_t g_rng = 0;
static uint32_t next_random() {
  if (g_rng == 0) g_rng = cirku_seed() | 1u;
  g_rng ^= g_rng << 13;
  g_rng ^= g_rng >> 17;
  g_rng ^= g_rng << 5;
  return g_rng;
}
void randomSeed(unsigned long seed) {
  if (seed != 0) g_rng = (uint32_t)seed;
}
long random_max(long max) { return max <= 0 ? 0 : (long)(next_random() % (uint32_t)max); }
long random_range(long min, long max) { return min >= max ? min : min + random_max(max - min); }
uint32_t esp_random(void) { return next_random(); }

unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout) {
  unsigned long start = micros();
  while (digitalRead(pin) == state)
    if (micros() - start > timeout) return 0;
  while (digitalRead(pin) != state)
    if (micros() - start > timeout) return 0;
  unsigned long begin = micros();
  while (digitalRead(pin) == state)
    if (micros() - start > timeout) return 0;
  return micros() - begin;
}
// The buzzer part reads the pin; without per-cycle PWM a tone is "on".
void tone(uint8_t pin, unsigned int frequency, unsigned long duration) {
  cirku_pin_mode(pin, OUTPUT);
  cirku_digital_write(pin, frequency > 0);
}
void noTone(uint8_t pin) { cirku_digital_write(pin, 0); }

// Entry points called by the runtime (exports).
__attribute__((export_name("cirku_setup"))) void cirku_setup(void) { setup(); }
__attribute__((export_name("cirku_loop"))) void cirku_loop(void) { loop(); }

} // extern "C"

void EspClass::restart() {
  Serial.println("ESP.restart() is not supported in the simulation");
  for (;;) delay(1000);
}

// ------------------------------------------------------------------------------ Stream / Serial

int Stream::timedRead() {
  unsigned long start = millis();
  do {
    int c = read();
    if (c >= 0) return c;
    delay(1);
  } while (millis() - start < timeout_);
  return -1;
}

String Stream::readString() {
  String out;
  int c;
  while ((c = timedRead()) >= 0) out += (char)c;
  return out;
}

String Stream::readStringUntil(char terminator) {
  String out;
  int c;
  while ((c = timedRead()) >= 0 && c != terminator) out += (char)c;
  return out;
}

size_t Stream::readBytes(uint8_t *buf, size_t n) {
  size_t got = 0;
  while (got < n) {
    int c = timedRead();
    if (c < 0) break;
    buf[got++] = (uint8_t)c;
  }
  return got;
}

long Stream::parseInt() {
  int c;
  do {
    c = timedRead();
  } while (c >= 0 && c != '-' && (c < '0' || c > '9'));
  if (c < 0) return 0;
  bool neg = c == '-';
  long v = neg ? 0 : c - '0';
  while ((c = peek()) >= '0' && c <= '9') {
    read();
    v = v * 10 + (c - '0');
  }
  return neg ? -v : v;
}

float Stream::parseFloat() {
  String s;
  int c;
  do {
    c = timedRead();
  } while (c >= 0 && c != '-' && c != '.' && (c < '0' || c > '9'));
  while (c >= 0 && (c == '-' || c == '.' || (c >= '0' && c <= '9'))) {
    s += (char)c;
    c = peek();
    if (c == '-' || c == '.' || (c >= '0' && c <= '9')) read();
    else break;
  }
  return s.toFloat();
}

int HardwareSerial::available() {
  return cirku_serial_available(port_) + (peeked_ >= 0 ? 1 : 0);
}

int HardwareSerial::read() {
  if (peeked_ >= 0) {
    int c = peeked_;
    peeked_ = -1;
    return c;
  }
  return cirku_serial_read(port_);
}

int HardwareSerial::peek() {
  if (peeked_ < 0) peeked_ = cirku_serial_read(port_);
  return peeked_;
}

size_t HardwareSerial::write(const uint8_t *buf, size_t n) {
  cirku_serial_write(port_, buf, (int32_t)n);
  return n;
}

// ------------------------------------------------------------------------------ Wire

uint8_t TwoWire::endTransmission(bool) {
  int32_t r = cirku_i2c(addr_, tx_, (int32_t)txLen_, nullptr, 0);
  txLen_ = 0;
  return r == 0 ? 0 : 2; // 2 = NACK on address
}

uint8_t TwoWire::requestFrom(uint8_t address, uint8_t quantity, bool) {
  if (quantity > sizeof(rx_)) quantity = sizeof(rx_);
  rxPos_ = 0;
  rxLen_ = 0;
  if (cirku_i2c(address, nullptr, 0, rx_, quantity) != 0) return 0;
  rxLen_ = quantity;
  return quantity;
}

// ------------------------------------------------------------------------------ WiFi

wl_status_t WiFiClass::begin(const char *ssid, const char *pass) {
  ssid_ = ssid ? ssid : "";
  pass_ = pass ? pass : "";
  cirku_wifi_begin(ssid_.c_str(), (int32_t)ssid_.length(), pass_.c_str(), (int32_t)pass_.length());
  return WL_DISCONNECTED;
}

bool WiFiClass::disconnect(bool, bool) {
  cirku_wifi_disconnect();
  return true;
}

bool WiFiClass::reconnect() {
  begin(ssid_.c_str(), pass_.c_str());
  return true;
}

wl_status_t WiFiClass::status() { return (wl_status_t)cirku_wifi_status(); }
IPAddress WiFiClass::localIP() { return IPAddress(cirku_wifi_ip()); }
IPAddress WiFiClass::gatewayIP() {
  uint32_t ip = cirku_wifi_ip();
  return ip ? IPAddress((ip & 0x00ffffffu) | (1u << 24)) : IPAddress();
}
int32_t WiFiClass::RSSI() { return cirku_wifi_rssi(); }
String WiFiClass::macAddress() { return String("24:0A:C4:00:00:01"); }

uint8_t WiFiClass::waitForConnectResult(unsigned long timeoutMs) {
  unsigned long start = millis();
  wl_status_t s;
  while ((s = status()) != WL_CONNECTED && s != WL_CONNECT_FAILED && s != WL_NO_SSID_AVAIL &&
         millis() - start < timeoutMs)
    delay(100);
  return s;
}

int WiFiClient::connect(const char *host, uint16_t port) {
  stop();
  handle_ = cirku_tcp_connect(host, port);
  return handle_ >= 0 ? 1 : 0;
}

int WiFiClient::connect(IPAddress ip, uint16_t port) { return connect(ip.toString().c_str(), port); }

size_t WiFiClient::write(const uint8_t *buf, size_t n) {
  if (handle_ < 0) return 0;
  int32_t r = cirku_tcp_write(handle_, buf, (int32_t)n);
  return r < 0 ? 0 : (size_t)r;
}

int WiFiClient::available() {
  if (handle_ < 0) return 0;
  return cirku_tcp_available(handle_) + (peeked_ >= 0 ? 1 : 0);
}

int WiFiClient::read() {
  if (peeked_ >= 0) {
    int c = peeked_;
    peeked_ = -1;
    return c;
  }
  uint8_t b;
  return read(&b, 1) == 1 ? b : -1;
}

int WiFiClient::read(uint8_t *buf, size_t n) {
  if (handle_ < 0) return -1;
  return cirku_tcp_read(handle_, buf, (int32_t)n);
}

int WiFiClient::peek() {
  if (peeked_ < 0) peeked_ = read();
  return peeked_;
}

uint8_t WiFiClient::connected() {
  if (handle_ < 0) return 0;
  return cirku_tcp_connected(handle_) || available() > 0;
}

void WiFiClient::stop() {
  if (handle_ >= 0) cirku_tcp_stop(handle_);
  handle_ = -1;
  peeked_ = -1;
}

// ------------------------------------------------------------------------------ PubSubClient

bool PubSubClient::setBufferSize(uint16_t size) {
  if (size == 0) return false;
  bufferSize_ = size;
  return true;
}

bool PubSubClient::connect(const char *id, const char *user, const char *pass,
                           const char *willTopic, uint8_t willQos, bool willRetain,
                           const char *willMessage, bool cleanSession) {
  if (handle_ < 0) handle_ = cirku_mqtt_new();
  int32_t willLen = willMessage ? (int32_t)strlen(willMessage) : 0;
  state_ = cirku_mqtt_connect(handle_, id, host_.c_str(), port_, user, pass, willTopic,
                              (const uint8_t *)willMessage, willLen, willQos, willRetain ? 1 : 0,
                              keepAlive_, cleanSession ? 1 : 0);
  return state_ == MQTT_CONNECTED;
}

void PubSubClient::disconnect() {
  if (handle_ >= 0) cirku_mqtt_disconnect(handle_);
  state_ = MQTT_DISCONNECTED;
}

bool PubSubClient::publish(const char *topic, const uint8_t *payload, unsigned int len,
                           bool retained) {
  if (!connected()) return false;
  // PubSubClient refuses packets larger than its buffer (2 + topic + payload + header).
  if (5 + 2 + strlen(topic) + len > bufferSize_) return false;
  return cirku_mqtt_publish(handle_, topic, payload, (int32_t)len, retained ? 1 : 0, 0) != 0;
}

bool PubSubClient::subscribe(const char *topic, uint8_t qos) {
  if (!connected() || qos > 1) return false;
  return cirku_mqtt_subscribe(handle_, topic, qos) != 0;
}

bool PubSubClient::unsubscribe(const char *topic) {
  if (!connected()) return false;
  return cirku_mqtt_unsubscribe(handle_, topic) != 0;
}

bool PubSubClient::connected() {
  if (handle_ < 0 || state_ != MQTT_CONNECTED) return false;
  if (!cirku_mqtt_connected(handle_)) {
    state_ = MQTT_CONNECTION_LOST;
    return false;
  }
  return true;
}

bool PubSubClient::loop() {
  if (!connected()) return false;
  char *topic = (char *)malloc(bufferSize_ + 1u);
  uint8_t *payload = (uint8_t *)malloc(bufferSize_ + 1u);
  int32_t lens[2];
  int32_t r;
  while (topic && payload &&
         (r = cirku_mqtt_next(handle_, topic, bufferSize_, payload, bufferSize_, lens)) != 0) {
    if (r < 0) {
      state_ = MQTT_CONNECTION_LOST;
      break;
    }
    // Messages bigger than the buffer are dropped, as PubSubClient does.
    if (lens[0] + lens[1] + 7 > bufferSize_) continue;
    payload[lens[1]] = 0;
    if (callback_) callback_(topic, payload, (unsigned int)lens[1]);
  }
  free(topic);
  free(payload);
  return state_ == MQTT_CONNECTED;
}

// ------------------------------------------------------------------------------ HTTPClient

int HTTPClient::sendRequest(const char *method, const uint8_t *body, size_t n) {
  int32_t status = cirku_http_request(method, url_.c_str(), headers_.c_str(), body, (int32_t)n,
                                      timeoutMs_);
  body_ = "";
  if (status > 0) {
    int32_t len = cirku_http_body(nullptr, 0);
    char *buf = (char *)malloc((size_t)len + 1);
    if (buf) {
      cirku_http_body((uint8_t *)buf, len);
      buf[len] = 0;
      body_ = buf;
      free(buf);
    }
  }
  return status;
}

String HTTPClient::errorToString(int error) {
  switch (error) {
  case HTTPC_ERROR_CONNECTION_REFUSED:
    return "connection refused";
  case HTTPC_ERROR_NOT_CONNECTED:
    return "not connected";
  case HTTPC_ERROR_CONNECTION_LOST:
    return "connection lost";
  case HTTPC_ERROR_READ_TIMEOUT:
    return "read Timeout";
  default:
    return String();
  }
}
