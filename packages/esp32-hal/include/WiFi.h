// Cirku ESP32 HAL: WiFi (station mode) and WiFiClient (TCP) on the simulated network.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <Arduino.h>

typedef enum {
  WL_IDLE_STATUS = 0,
  WL_NO_SSID_AVAIL = 1,
  WL_SCAN_COMPLETED = 2,
  WL_CONNECTED = 3,
  WL_CONNECT_FAILED = 4,
  WL_CONNECTION_LOST = 5,
  WL_DISCONNECTED = 6,
} wl_status_t;

typedef enum { WIFI_OFF = 0, WIFI_STA = 1, WIFI_AP = 2, WIFI_AP_STA = 3 } wifi_mode_t;

class WiFiClass {
public:
  wl_status_t begin(const char *ssid, const char *pass = nullptr);
  wl_status_t begin(const String &ssid, const String &pass) {
    return begin(ssid.c_str(), pass.c_str());
  }
  bool disconnect(bool wifiOff = false, bool eraseAp = false);
  bool reconnect();
  wl_status_t status();
  bool isConnected() { return status() == WL_CONNECTED; }
  IPAddress localIP();
  IPAddress gatewayIP();
  IPAddress subnetMask() { return IPAddress(255, 255, 255, 0); }
  int32_t RSSI();
  String SSID() { return ssid_; }
  String macAddress();
  bool mode(wifi_mode_t m) {
    mode_ = m;
    return true;
  }
  wifi_mode_t getMode() { return mode_; }
  bool setHostname(const char *name) {
    hostname_ = name;
    return true;
  }
  bool hostname(const char *name) { return setHostname(name); }
  String hostname() { return hostname_; }
  const char *getHostname() { return hostname_.c_str(); }
  void setAutoReconnect(bool v) {}
  void persistent(bool v) {}
  void setSleep(bool v) {}
  uint8_t waitForConnectResult(unsigned long timeoutMs = 60000);

private:
  String ssid_;
  String pass_;
#ifdef CIRKU_ESP8266
  String hostname_ = "ESP-CIRKU";
#else
  String hostname_ = "esp32";
#endif
  wifi_mode_t mode_ = WIFI_STA;
};

extern WiFiClass WiFi;

class Client : public Stream {
public:
  virtual int connect(const char *host, uint16_t port) = 0;
  virtual int connect(IPAddress ip, uint16_t port) = 0;
  virtual uint8_t connected() = 0;
  virtual void stop() = 0;
  virtual operator bool() = 0;
};

class WiFiClient : public Client {
public:
  WiFiClient() {}
  ~WiFiClient() override {}
  int connect(const char *host, uint16_t port) override;
  int connect(IPAddress ip, uint16_t port) override;
  size_t write(uint8_t b) override { return write(&b, 1); }
  size_t write(const uint8_t *buf, size_t n) override;
  using Print::write;
  int available() override;
  int read() override;
  int read(uint8_t *buf, size_t n);
  int peek() override;
  uint8_t connected() override;
  void stop() override;
  operator bool() override { return connected(); }
  void setTimeout(unsigned long ms) { Stream::setTimeout(ms); }
  void setNoDelay(bool) {}

private:
  friend class WiFiServer;
  explicit WiFiClient(int handle) : handle_(handle) {}
  int handle_ = -1;
  int peeked_ = -1;
};

// A TCP server on this board's address (Arduino-ESP32 WiFiServer): connections wait until the
// sketch takes them with available() / accept().
class WiFiServer {
public:
  WiFiServer(uint16_t port = 80, uint8_t maxClients = 4) : port_(port) {}
  ~WiFiServer() { end(); }
  void begin(uint16_t port = 0);
  void begin(uint16_t port, int) { begin(port); }
  void end();
  void close() { end(); }
  void stop() { end(); }
  WiFiClient accept();
  WiFiClient available() { return accept(); }
  bool hasClient();
  void setNoDelay(bool) {}
  operator bool() { return handle_ >= 0; }
  uint16_t port() const { return port_; }

private:
  uint16_t port_;
  int handle_ = -1;
  int pending_ = -1;
};

typedef WiFiClient WiFiClientSecure;
