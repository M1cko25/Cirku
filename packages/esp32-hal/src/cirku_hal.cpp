// Cirku ESP32 / ESP8266 HAL implementation (ADR-046, ADR-054; -DCIRKU_ESP8266 selects the ESP8266). Compiled together with the user's sketch.
// SPDX-License-Identifier: GPL-3.0-only
#include <Arduino.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <Wire.h>
#include <WebServer.h>
#ifndef CIRKU_ESP8266
#include <SD_MMC.h>
#include <esp_camera.h>
#endif

HardwareSerial Serial(0);
HardwareSerial Serial1(1);
HardwareSerial Serial2(2);
WiFiClass WiFi;
#ifndef CIRKU_ESP8266
fs::SDMMCFS SD_MMC;
#endif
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
void analogWrite(uint8_t pin, int value) {
  cirku_pwm_write(pin, 1000, constrain((double)value / PWMRANGE, 0.0, 1.0), 0);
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
void tone(uint8_t pin, unsigned int frequency, unsigned long duration) {
  cirku_pwm_write(pin, frequency, frequency > 0 ? 0.5 : 0, (int32_t)duration);
}
void noTone(uint8_t pin) { cirku_digital_write(pin, 0); }

// Entry points called by the runtime (exports).
__attribute__((export_name("cirku_setup"))) void cirku_setup(void) { setup(); }
__attribute__((export_name("cirku_loop"))) void cirku_loop(void) { loop(); }

} // extern "C"

// ------------------------------------------------------------------------------ LEDC (PWM)

#ifndef CIRKU_ESP8266
struct LedcOutput {
  double freq = 0;
  uint8_t bits = 8;
  uint32_t duty = 0;
};
static const uint8_t LEDC_CHANNELS = 16;
static const uint8_t LEDC_PINS = 40;
static LedcOutput g_ledc_channels[LEDC_CHANNELS];
static LedcOutput g_ledc_pins[LEDC_PINS];
static bool g_ledc_pin_attached[LEDC_PINS];     // core 3.x: ledcAttach
static uint8_t g_ledc_channel_of_pin[LEDC_PINS]; // core 2.x: channel + 1, 0 = none

static bool ledc_by_pin(uint8_t target) {
  return target < LEDC_PINS && g_ledc_pin_attached[target];
}
static LedcOutput *ledc_output(uint8_t target) {
  if (ledc_by_pin(target)) return &g_ledc_pins[target];
  return target < LEDC_CHANNELS ? &g_ledc_channels[target] : nullptr;
}
static void ledc_drive(uint8_t pin, const LedcOutput &out) {
  double full = (double)(1UL << out.bits);
  cirku_pwm_write(pin, out.freq, constrain(out.duty / full, 0.0, 1.0), 0);
}
static void ledc_apply(uint8_t target) {
  if (ledc_by_pin(target)) {
    ledc_drive(target, g_ledc_pins[target]);
    return;
  }
  for (uint8_t pin = 0; pin < LEDC_PINS; pin++)
    if (g_ledc_channel_of_pin[pin] == target + 1) ledc_drive(pin, g_ledc_channels[target]);
}

double ledcSetup(uint8_t channel, double freq, uint8_t bits) {
  if (channel >= LEDC_CHANNELS || bits < 1 || bits > 20) return 0;
  g_ledc_channels[channel].freq = freq;
  g_ledc_channels[channel].bits = bits;
  ledc_apply(channel);
  return freq;
}
void ledcAttachPin(uint8_t pin, uint8_t channel) {
  if (pin >= LEDC_PINS || channel >= LEDC_CHANNELS) return;
  g_ledc_pin_attached[pin] = false;
  g_ledc_channel_of_pin[pin] = channel + 1;
  ledc_drive(pin, g_ledc_channels[channel]);
}
void ledcDetachPin(uint8_t pin) { ledcDetach(pin); }

bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t bits) {
  if (pin >= LEDC_PINS || bits < 1 || bits > 20) return false;
  g_ledc_channel_of_pin[pin] = 0;
  g_ledc_pin_attached[pin] = true;
  g_ledc_pins[pin].freq = freq;
  g_ledc_pins[pin].bits = bits;
  g_ledc_pins[pin].duty = 0;
  ledc_drive(pin, g_ledc_pins[pin]);
  return true;
}
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t bits, uint8_t) {
  return ledcAttach(pin, freq, bits);
}
bool ledcDetach(uint8_t pin) {
  if (pin >= LEDC_PINS) return false;
  g_ledc_pin_attached[pin] = false;
  g_ledc_channel_of_pin[pin] = 0;
  cirku_digital_write(pin, 0);
  return true;
}

bool ledcWrite(uint8_t target, uint32_t duty) {
  LedcOutput *out = ledc_output(target);
  if (!out) return false;
  out->duty = duty;
  ledc_apply(target);
  return true;
}
double ledcWriteTone(uint8_t target, double freq) {
  LedcOutput *out = ledc_output(target);
  if (!out) return 0;
  // As the real core: a tone is 10-bit at half duty, 0 Hz is silence.
  if (freq > 0) {
    out->freq = freq;
    out->bits = 10;
  }
  out->duty = freq > 0 ? 512 : 0;
  ledc_apply(target);
  return freq;
}
double ledcWriteNote(uint8_t target, note_t note, uint8_t octave) {
  static const uint16_t base[NOTE_MAX] = {4186, 4435, 4699, 4978, 5274, 5588,
                                          5920, 6272, 6645, 7040, 7459, 7902};
  if (octave > 8 || note >= NOTE_MAX) return 0;
  return ledcWriteTone(target, (double)base[note] / (double)(1 << (8 - octave)));
}
uint32_t ledcRead(uint8_t target) {
  LedcOutput *out = ledc_output(target);
  return out ? out->duty : 0;
}
double ledcReadFreq(uint8_t target) {
  LedcOutput *out = ledc_output(target);
  return out && out->duty > 0 ? out->freq : 0;
}
#endif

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

// ------------------------------------------------------------------------------ WiFiServer

void WiFiServer::begin(uint16_t port) {
  if (port) port_ = port;
  if (handle_ >= 0) return;
  handle_ = cirku_tcp_listen(port_);
}

void WiFiServer::end() {
  if (handle_ >= 0) cirku_tcp_unlisten(handle_);
  handle_ = -1;
  pending_ = -1;
}

WiFiClient WiFiServer::accept() {
  if (handle_ < 0) return WiFiClient();
  int h = pending_ >= 0 ? pending_ : cirku_tcp_accept(handle_);
  pending_ = -1;
  return h >= 0 ? WiFiClient(h) : WiFiClient();
}

bool WiFiServer::hasClient() {
  if (handle_ < 0) return false;
  if (pending_ < 0) pending_ = cirku_tcp_accept(handle_);
  return pending_ >= 0;
}

// ------------------------------------------------------------------------------ WebServer

static const char *http_reason(int code) {
  switch (code) {
  case 200: return "OK";
  case 201: return "Created";
  case 204: return "No Content";
  case 301: return "Moved Permanently";
  case 302: return "Found";
  case 400: return "Bad Request";
  case 401: return "Unauthorized";
  case 403: return "Forbidden";
  case 404: return "Not Found";
  case 405: return "Method Not Allowed";
  case 500: return "Internal Server Error";
  default: return "OK";
  }
}

void WebServer::on(const char *uri, HTTPMethod method, THandlerFunction fn) {
  if (routeCount_ >= MAX_ROUTES) return;
  routes_[routeCount_++] = Route{String(uri), method, fn};
}

int WebServer::findArg(const char *name) const {
  for (int i = 0; i < argCount_; i++)
    if (argNames_[i] == name) return i;
  return -1;
}

String WebServer::arg(const String &name) const {
  int i = findArg(name.c_str());
  return i >= 0 ? argValues_[i] : String();
}

String WebServer::header(const String &name) const {
  String key = name;
  key.toLowerCase();
  int from = 0;
  while (from < (int)headersText_.length()) {
    int end = headersText_.indexOf('\n', from);
    if (end < 0) end = headersText_.length();
    String line = headersText_.substring(from, end);
    int colon = line.indexOf(':');
    if (colon > 0) {
      String k = line.substring(0, colon);
      k.toLowerCase();
      if (k == key) {
        String v = line.substring(colon + 1);
        v.trim();
        return v;
      }
    }
    from = end + 1;
  }
  return String();
}

static String url_decode(const String &s) {
  String out;
  for (unsigned int i = 0; i < s.length(); i++) {
    char ch = s[i];
    if (ch == '+') out += ' ';
    else if (ch == '%' && i + 2 < s.length() + 0u) {
      char hex[3] = {s[i + 1], s[i + 2], 0};
      out += (char)strtol(hex, nullptr, 16);
      i += 2;
    } else out += ch;
  }
  return out;
}

void WebServer::parseQuery(const String &q) {
  int from = 0;
  while (from < (int)q.length() && argCount_ < MAX_ARGS) {
    int amp = q.indexOf('&', from);
    if (amp < 0) amp = q.length();
    String pair = q.substring(from, amp);
    int eq = pair.indexOf('=');
    if (eq >= 0) {
      argNames_[argCount_] = url_decode(pair.substring(0, eq));
      argValues_[argCount_] = url_decode(pair.substring(eq + 1));
      argCount_++;
    } else if (pair.length() > 0) {
      argNames_[argCount_] = url_decode(pair);
      argValues_[argCount_++] = "";
    }
    from = amp + 1;
  }
}

static String read_line(WiFiClient &c, unsigned long timeoutMs) {
  String line;
  unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    if (c.available() > 0) {
      int ch = c.read();
      if (ch < 0) continue;
      if (ch == '\n') return line;
      if (ch != '\r') line += (char)ch;
    } else if (!c.connected()) {
      break;
    } else {
      delay(1);
    }
  }
  return line;
}

void WebServer::handleClient() {
  client_ = server_.accept();
  if (!client_) return;
  String request = read_line(client_, 2000);
  if (request.length() == 0) {
    client_.stop();
    return;
  }
  int sp1 = request.indexOf(' ');
  int sp2 = request.indexOf(' ', sp1 + 1);
  String m = request.substring(0, sp1);
  String target = request.substring(sp1 + 1, sp2 > 0 ? sp2 : request.length());
  method_ = m == "GET" ? HTTP_GET : m == "POST" ? HTTP_POST : m == "PUT" ? HTTP_PUT
          : m == "PATCH" ? HTTP_PATCH : m == "DELETE" ? HTTP_DELETE : HTTP_OPTIONS;
  headersText_ = "";
  for (;;) {
    String line = read_line(client_, 2000);
    if (line.length() == 0) break;
    headersText_ += line + "\n";
  }
  argCount_ = 0;
  extra_ = "";
  int q = target.indexOf('?');
  uri_ = q >= 0 ? target.substring(0, q) : target;
  if (q >= 0) parseQuery(target.substring(q + 1));
  long bodyLen = header("Content-Length").toInt();
  if (bodyLen > 0 && bodyLen < 4096) {
    String body;
    unsigned long start = millis();
    while ((long)body.length() < bodyLen && millis() - start < 2000) {
      if (client_.available() > 0) body += (char)client_.read();
      else delay(1);
    }
    if (argCount_ < MAX_ARGS) {
      argNames_[argCount_] = "plain";
      argValues_[argCount_++] = body;
    }
    if (header("Content-Type").startsWith("application/x-www-form-urlencoded")) parseQuery(body);
  }
  THandlerFunction fn = notFound_;
  for (int i = 0; i < routeCount_; i++) {
    if (routes_[i].uri == uri_ && (routes_[i].method == HTTP_ANY || routes_[i].method == method_)) {
      fn = routes_[i].fn;
      break;
    }
  }
  if (fn) fn();
  else send(404, "text/plain", "Not found: " + uri_);
  client_.stop();
}

void WebServer::send(int code, const char *contentType, const String &content) {
  String head = String("HTTP/1.1 ") + String(code) + " " + http_reason(code) + "\r\n";
  head += String("Content-Type: ") + contentType + "\r\n";
  head += String("Content-Length: ") + String((unsigned int)content.length()) + "\r\n";
  head += "Connection: close\r\n" + extra_ + "\r\n";
  extra_ = "";
  client_.write((const uint8_t *)head.c_str(), head.length());
  if (content.length() > 0) client_.write((const uint8_t *)content.c_str(), content.length());
}

void WebServer::sendStreamHeaders(int code, const char *contentType, const char *extraHeaders) {
  String head = String("HTTP/1.1 ") + String(code) + " " + http_reason(code) + "\r\n";
  head += String("Content-Type: ") + contentType + "\r\n";
  head += "Connection: close\r\n";
  head += extra_;
  head += extraHeaders;
  head += "\r\n";
  extra_ = "";
  client_.write((const uint8_t *)head.c_str(), head.length());
}

#ifndef CIRKU_ESP8266
// ------------------------------------------------------------------------------ SD / FS

namespace fs {

static String base_name(const String &path) {
  int i = path.lastIndexOf('/');
  return i >= 0 ? path.substring(i + 1) : path;
}

File FS::open(const char *path, const char *mode, const bool) {
  File f;
  String p = path ? path : "";
  if (p.length() == 0 || p[0] != '/') p = String("/") + p;
  int m = mode && mode[0] == 'w' ? 1 : (mode && mode[0] == 'a' ? 2 : 0);
  int32_t h = cirku_sd_open(p.c_str(), m);
  f.path_ = p;
  f.name_ = base_name(p);
  if (h == -2) {
    f.dir_ = cirku_sd_list(p.c_str());
    return f.dir_ >= 0 ? f : File();
  }
  if (h < 0) return File();
  f.h_ = h;
  f.size_ = (size_t)cirku_sd_size(h);
  f.pos_ = m == 2 ? f.size_ : 0;
  return f;
}

size_t File::write(const uint8_t *buf, size_t n) {
  if (h_ < 0 || n == 0) return 0;
  int32_t w = cirku_sd_write(h_, buf, (int32_t)n);
  if (w <= 0) return 0;
  pos_ += (size_t)w;
  if (pos_ > size_) size_ = pos_;
  return (size_t)w;
}

size_t File::read(uint8_t *buf, size_t n) {
  if (h_ < 0 || n == 0) return 0;
  size_t got = 0;
  if (peeked_ >= 0) {
    buf[got++] = (uint8_t)peeked_;
    peeked_ = -1;
  }
  if (got < n) {
    int32_t r = cirku_sd_read(h_, buf + got, (int32_t)(n - got));
    if (r > 0) {
      got += (size_t)r;
      pos_ += (size_t)r;
    }
  }
  return got;
}

int File::read() {
  uint8_t b;
  return read(&b, 1) == 1 ? b : -1;
}

int File::peek() {
  if (peeked_ < 0) peeked_ = read();
  return peeked_;
}

int File::available() {
  if (h_ < 0) return 0;
  return (int)(size_ - pos_) + (peeked_ >= 0 ? 1 : 0);
}

void File::flush() {
  if (h_ >= 0) cirku_sd_flush(h_);
}

bool File::seek(uint32_t pos) {
  if (h_ < 0 || !cirku_sd_seek(h_, (int32_t)pos)) return false;
  pos_ = pos;
  peeked_ = -1;
  return true;
}

void File::close() {
  if (h_ >= 0) cirku_sd_close(h_);
  h_ = -1;
  dir_ = -1;
}

File File::openNextFile(const char *mode) {
  if (dir_ < 0) return File();
  char name[96];
  int32_t info[2];
  if (!cirku_sd_next(dir_, name, sizeof(name), info)) {
    dir_ = -1;
    return File();
  }
  String path = path_.endsWith("/") ? path_ + name : path_ + "/" + name;
  FS card;
  return card.open(path.c_str(), mode);
}

} // namespace fs

// ------------------------------------------------------------------------------ camera

#define CAM_P_FRAMESIZE 1
#define CAM_P_QUALITY 2
#define CAM_P_VFLIP 3
#define CAM_P_HMIRROR 4
#define CAM_P_EFFECT 5
#define CAM_P_BRIGHTNESS 6
#define CAM_P_CONTRAST 7
#define CAM_P_SATURATION 8
#define CAM_P_OTHER 9

static sensor_t g_sensor;
static bool g_cam_ready = false;

static int cam_set_framesize(sensor_t *s, framesize_t fs) {
  if ((int)fs < 0 || fs > FRAMESIZE_UXGA) return -1; // the OV2640 stops at UXGA
  if (cirku_cam_set(CAM_P_FRAMESIZE, (int32_t)fs) != 0) return -1;
  s->status.framesize = fs;
  return 0;
}
static int cam_set_pixformat(sensor_t *s, pixformat_t) { return -1; } // fixed at init
static int cam_noop(sensor_t *) { return 0; }
#define CAM_SETTER(fn, param, field)                                                          \
  static int fn(sensor_t *s, int v) {                                                         \
    s->status.field = (decltype(s->status.field))v;                                           \
    return cirku_cam_set(param, v);                                                           \
  }
CAM_SETTER(cam_set_quality, CAM_P_QUALITY, quality)
CAM_SETTER(cam_set_vflip, CAM_P_VFLIP, vflip)
CAM_SETTER(cam_set_hmirror, CAM_P_HMIRROR, hmirror)
CAM_SETTER(cam_set_effect, CAM_P_EFFECT, special_effect)
CAM_SETTER(cam_set_brightness, CAM_P_BRIGHTNESS, brightness)
CAM_SETTER(cam_set_contrast, CAM_P_CONTRAST, contrast)
CAM_SETTER(cam_set_saturation, CAM_P_SATURATION, saturation)
CAM_SETTER(cam_set_sharpness, CAM_P_OTHER, sharpness)
CAM_SETTER(cam_set_denoise, CAM_P_OTHER, denoise)
CAM_SETTER(cam_set_colorbar, CAM_P_OTHER, colorbar)
CAM_SETTER(cam_set_whitebal, CAM_P_OTHER, awb)
CAM_SETTER(cam_set_gain_ctrl, CAM_P_OTHER, agc)
CAM_SETTER(cam_set_exposure_ctrl, CAM_P_OTHER, aec)
CAM_SETTER(cam_set_aec2, CAM_P_OTHER, aec2)
CAM_SETTER(cam_set_awb_gain, CAM_P_OTHER, awb_gain)
CAM_SETTER(cam_set_agc_gain, CAM_P_OTHER, agc_gain)
CAM_SETTER(cam_set_aec_value, CAM_P_OTHER, aec_value)
CAM_SETTER(cam_set_wb_mode, CAM_P_OTHER, wb_mode)
CAM_SETTER(cam_set_ae_level, CAM_P_OTHER, ae_level)
CAM_SETTER(cam_set_dcw, CAM_P_OTHER, dcw)
CAM_SETTER(cam_set_bpc, CAM_P_OTHER, bpc)
CAM_SETTER(cam_set_wpc, CAM_P_OTHER, wpc)
CAM_SETTER(cam_set_raw_gma, CAM_P_OTHER, raw_gma)
CAM_SETTER(cam_set_lenc, CAM_P_OTHER, lenc)
static int cam_set_gainceiling(sensor_t *s, gainceiling_t g) {
  s->status.gainceiling = (uint8_t)g;
  return cirku_cam_set(CAM_P_OTHER, (int32_t)g);
}

// The ESP32-CAM (AI-Thinker) wires the OV2640 to fixed GPIOs; a configuration with other pins
// cannot find the sensor, as on the real board.
static bool cam_pins_ok(const camera_config_t *c) {
  return c->pin_pwdn == 32 && c->pin_xclk == 0 && c->pin_sccb_sda == 26 && c->pin_sccb_scl == 27 &&
         c->pin_d7 == 35 && c->pin_d6 == 34 && c->pin_d5 == 39 && c->pin_d4 == 36 &&
         c->pin_d3 == 21 && c->pin_d2 == 19 && c->pin_d1 == 18 && c->pin_d0 == 5 &&
         c->pin_vsync == 25 && c->pin_href == 23 && c->pin_pclk == 22;
}

static void cam_log_error(int err) {
  char line[128];
  int n = snprintf(line, sizeof(line), "E (%lu) camera: Camera probe failed with error 0x%x(%s)\r\n",
                   (unsigned long)millis(), err, esp_err_to_name(err));
  if (n > 0) cirku_serial_write(0, (const uint8_t *)line, n);
}

extern "C" {

esp_err_t esp_camera_init(const camera_config_t *config) {
  if (!config) return ESP_ERR_INVALID_ARG;
  if (g_cam_ready) return ESP_ERR_INVALID_STATE;
  int err = cirku_cam_init((int32_t)config->frame_size, config->jpeg_quality,
                           (int32_t)config->pixel_format, cam_pins_ok(config) ? 1 : 0);
  if (err != ESP_OK) {
    cam_log_error(err);
    return err;
  }
  memset(&g_sensor, 0, sizeof(g_sensor));
  g_sensor.id = {0x7F, 0xA2, OV2640_PID, 0x42};
  g_sensor.slv_addr = 0x30;
  g_sensor.pixformat = config->pixel_format;
  g_sensor.xclk_freq_hz = config->xclk_freq_hz;
  g_sensor.status.framesize = config->frame_size;
  g_sensor.status.quality = (uint8_t)config->jpeg_quality;
  g_sensor.status.awb = 1;
  g_sensor.status.aec = 1;
  g_sensor.status.agc = 1;
  g_sensor.status.aec2 = 1;
  g_sensor.status.gainceiling = 0;
  g_sensor.status.bpc = 0;
  g_sensor.status.wpc = 1;
  g_sensor.status.raw_gma = 1;
  g_sensor.status.lenc = 1;
  g_sensor.status.dcw = 1;
  g_sensor.init_status = cam_noop;
  g_sensor.reset = cam_noop;
  g_sensor.set_pixformat = cam_set_pixformat;
  g_sensor.set_framesize = cam_set_framesize;
  g_sensor.set_contrast = cam_set_contrast;
  g_sensor.set_brightness = cam_set_brightness;
  g_sensor.set_saturation = cam_set_saturation;
  g_sensor.set_sharpness = cam_set_sharpness;
  g_sensor.set_denoise = cam_set_denoise;
  g_sensor.set_gainceiling = cam_set_gainceiling;
  g_sensor.set_quality = cam_set_quality;
  g_sensor.set_colorbar = cam_set_colorbar;
  g_sensor.set_whitebal = cam_set_whitebal;
  g_sensor.set_gain_ctrl = cam_set_gain_ctrl;
  g_sensor.set_exposure_ctrl = cam_set_exposure_ctrl;
  g_sensor.set_hmirror = cam_set_hmirror;
  g_sensor.set_vflip = cam_set_vflip;
  g_sensor.set_aec2 = cam_set_aec2;
  g_sensor.set_awb_gain = cam_set_awb_gain;
  g_sensor.set_agc_gain = cam_set_agc_gain;
  g_sensor.set_aec_value = cam_set_aec_value;
  g_sensor.set_special_effect = cam_set_effect;
  g_sensor.set_wb_mode = cam_set_wb_mode;
  g_sensor.set_ae_level = cam_set_ae_level;
  g_sensor.set_dcw = cam_set_dcw;
  g_sensor.set_bpc = cam_set_bpc;
  g_sensor.set_wpc = cam_set_wpc;
  g_sensor.set_raw_gma = cam_set_raw_gma;
  g_sensor.set_lenc = cam_set_lenc;
  g_cam_ready = true;
  return ESP_OK;
}

esp_err_t esp_camera_deinit(void) {
  if (!g_cam_ready) return ESP_ERR_INVALID_STATE;
  cirku_cam_deinit();
  g_cam_ready = false;
  return ESP_OK;
}

sensor_t *esp_camera_sensor_get(void) { return g_cam_ready ? &g_sensor : nullptr; }

camera_fb_t *esp_camera_fb_get(void) {
  if (!g_cam_ready) return nullptr;
  int32_t info[4] = {0, 0, 0, 0};
  int32_t len = cirku_cam_capture(info);
  if (len <= 0) return nullptr;
  camera_fb_t *fb = (camera_fb_t *)malloc(sizeof(camera_fb_t));
  uint8_t *buf = (uint8_t *)malloc((size_t)len);
  if (!fb || !buf) {
    free(fb);
    free(buf);
    return nullptr;
  }
  cirku_cam_copy(buf, len);
  fb->buf = buf;
  fb->len = (size_t)len;
  fb->width = (size_t)info[0];
  fb->height = (size_t)info[1];
  fb->format = (pixformat_t)info[2];
  int64_t us = cirku_micros();
  fb->timestamp.tv_sec = (time_t)(us / 1000000);
  fb->timestamp.tv_usec = (suseconds_t)(us % 1000000);
  return fb;
}

void esp_camera_fb_return(camera_fb_t *fb) {
  if (!fb) return;
  free(fb->buf);
  free(fb);
}

} // extern "C"
#endif // !CIRKU_ESP8266
