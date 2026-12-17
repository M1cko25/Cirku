// Cirku ESP32 HAL: PubSubClient (knolleary) API on Cirku's built-in MQTT broker.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <WiFi.h>

#define MQTT_VERSION_3_1_1 4
#define MQTT_MAX_PACKET_SIZE 256
#define MQTT_KEEPALIVE 15
#define MQTT_SOCKET_TIMEOUT 15

#define MQTT_CONNECTION_TIMEOUT -4
#define MQTT_CONNECTION_LOST -3
#define MQTT_CONNECT_FAILED -2
#define MQTT_DISCONNECTED -1
#define MQTT_CONNECTED 0
#define MQTT_CONNECT_BAD_PROTOCOL 1
#define MQTT_CONNECT_BAD_CLIENT_ID 2
#define MQTT_CONNECT_UNAVAILABLE 3
#define MQTT_CONNECT_BAD_CREDENTIALS 4
#define MQTT_CONNECT_UNAUTHORIZED 5

#define MQTT_CALLBACK_SIGNATURE void (*callback)(char *, uint8_t *, unsigned int)

class PubSubClient {
public:
  typedef void (*Callback)(char *, uint8_t *, unsigned int);
  PubSubClient() {}
  explicit PubSubClient(Client &) {}
  PubSubClient(const char *host, uint16_t port, Client &) { setServer(host, port); }
  PubSubClient(IPAddress ip, uint16_t port, Client &) { setServer(ip, port); }

  PubSubClient &setServer(const char *host, uint16_t port) {
    host_ = host;
    port_ = port;
    return *this;
  }
  PubSubClient &setServer(IPAddress ip, uint16_t port) {
    host_ = ip.toString();
    port_ = port;
    return *this;
  }
  PubSubClient &setCallback(Callback cb) {
    callback_ = cb;
    return *this;
  }
  PubSubClient &setClient(Client &) { return *this; }
  PubSubClient &setKeepAlive(uint16_t s) {
    keepAlive_ = s;
    return *this;
  }
  PubSubClient &setSocketTimeout(uint16_t) { return *this; }
  bool setBufferSize(uint16_t size);
  uint16_t getBufferSize() { return bufferSize_; }

  bool connect(const char *id) { return connect(id, nullptr, nullptr, nullptr, 0, false, nullptr, true); }
  bool connect(const char *id, const char *user, const char *pass) {
    return connect(id, user, pass, nullptr, 0, false, nullptr, true);
  }
  bool connect(const char *id, const char *willTopic, uint8_t willQos, bool willRetain,
               const char *willMessage) {
    return connect(id, nullptr, nullptr, willTopic, willQos, willRetain, willMessage, true);
  }
  bool connect(const char *id, const char *user, const char *pass, const char *willTopic,
               uint8_t willQos, bool willRetain, const char *willMessage) {
    return connect(id, user, pass, willTopic, willQos, willRetain, willMessage, true);
  }
  bool connect(const char *id, const char *user, const char *pass, const char *willTopic,
               uint8_t willQos, bool willRetain, const char *willMessage, bool cleanSession);
  void disconnect();

  bool publish(const char *topic, const char *payload) { return publish(topic, payload, false); }
  bool publish(const char *topic, const char *payload, bool retained) {
    return publish(topic, (const uint8_t *)payload, payload ? strlen(payload) : 0, retained);
  }
  bool publish(const char *topic, const uint8_t *payload, unsigned int len) {
    return publish(topic, payload, len, false);
  }
  bool publish(const char *topic, const uint8_t *payload, unsigned int len, bool retained);
  bool publish_P(const char *topic, const char *payload, bool retained) {
    return publish(topic, payload, retained);
  }
  bool subscribe(const char *topic) { return subscribe(topic, 0); }
  bool subscribe(const char *topic, uint8_t qos);
  bool unsubscribe(const char *topic);
  bool loop();
  bool connected();
  int state() { return state_; }

private:
  int handle_ = -1;
  int state_ = MQTT_DISCONNECTED;
  String host_;
  uint16_t port_ = 1883;
  uint16_t keepAlive_ = MQTT_KEEPALIVE;
  uint16_t bufferSize_ = MQTT_MAX_PACKET_SIZE;
  Callback callback_ = nullptr;
};
