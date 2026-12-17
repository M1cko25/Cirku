// Cirku ESP32 HAL: functions the simulator provides to a sketch compiled to WebAssembly
// (ADR-046). Everything a sketch does to hardware or the network goes through these imports.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdint.h>
#include <stddef.h>

#define CIRKU_IMPORT(name) __attribute__((import_module("cirku"), import_name(#name)))

#ifdef __cplusplus
extern "C" {
#endif

CIRKU_IMPORT(pin_mode) void cirku_pin_mode(int32_t pin, int32_t mode);
CIRKU_IMPORT(digital_write) void cirku_digital_write(int32_t pin, int32_t value);
CIRKU_IMPORT(digital_read) int32_t cirku_digital_read(int32_t pin);
CIRKU_IMPORT(analog_read) int32_t cirku_analog_read(int32_t pin);
CIRKU_IMPORT(sleep_us) void cirku_sleep_us(int64_t us);
CIRKU_IMPORT(micros) int64_t cirku_micros(void);
CIRKU_IMPORT(seed) uint32_t cirku_seed(void);

CIRKU_IMPORT(serial_write) void cirku_serial_write(int32_t port, const uint8_t *data, int32_t len);
CIRKU_IMPORT(serial_available) int32_t cirku_serial_available(int32_t port);
CIRKU_IMPORT(serial_read) int32_t cirku_serial_read(int32_t port);

CIRKU_IMPORT(i2c) int32_t cirku_i2c(int32_t addr, const uint8_t *wbuf, int32_t wlen, uint8_t *rbuf,
                                    int32_t rlen);

CIRKU_IMPORT(wifi_begin)
void cirku_wifi_begin(const char *ssid, int32_t ssid_len, const char *pass, int32_t pass_len);
CIRKU_IMPORT(wifi_disconnect) void cirku_wifi_disconnect(void);
CIRKU_IMPORT(wifi_status) int32_t cirku_wifi_status(void);
CIRKU_IMPORT(wifi_ip) uint32_t cirku_wifi_ip(void);
CIRKU_IMPORT(wifi_rssi) int32_t cirku_wifi_rssi(void);

CIRKU_IMPORT(mqtt_new) int32_t cirku_mqtt_new(void);
// Blocks until CONNACK or failure. Returns 0 (connected) or a PubSubClient state code.
CIRKU_IMPORT(mqtt_connect)
int32_t cirku_mqtt_connect(int32_t h, const char *client_id, const char *host, int32_t port,
                           const char *user, const char *pass, const char *will_topic,
                           const uint8_t *will_msg, int32_t will_len, int32_t will_qos,
                           int32_t will_retain, int32_t keep_alive, int32_t clean_session);
CIRKU_IMPORT(mqtt_connected) int32_t cirku_mqtt_connected(int32_t h);
CIRKU_IMPORT(mqtt_publish)
int32_t cirku_mqtt_publish(int32_t h, const char *topic, const uint8_t *payload, int32_t len,
                           int32_t retain, int32_t qos);
CIRKU_IMPORT(mqtt_subscribe) int32_t cirku_mqtt_subscribe(int32_t h, const char *topic, int32_t qos);
CIRKU_IMPORT(mqtt_unsubscribe) int32_t cirku_mqtt_unsubscribe(int32_t h, const char *topic);
// Copies the next received message: returns 1 (lens[0] = topic, lens[1] = payload length),
// 0 if none, -1 if the connection is gone. Topic is NUL-terminated.
CIRKU_IMPORT(mqtt_next)
int32_t cirku_mqtt_next(int32_t h, char *topic, int32_t topic_cap, uint8_t *payload,
                        int32_t payload_cap, int32_t *lens);
CIRKU_IMPORT(mqtt_disconnect) void cirku_mqtt_disconnect(int32_t h);

// Blocks until the response. Returns the status code or a negative HTTPClient error.
CIRKU_IMPORT(http_request)
int32_t cirku_http_request(const char *method, const char *url, const char *headers,
                           const uint8_t *body, int32_t body_len, int32_t timeout_ms);
// Copies the last response body; returns its full length.
CIRKU_IMPORT(http_body) int32_t cirku_http_body(uint8_t *buf, int32_t cap);

CIRKU_IMPORT(tcp_connect) int32_t cirku_tcp_connect(const char *host, int32_t port);
CIRKU_IMPORT(tcp_write) int32_t cirku_tcp_write(int32_t h, const uint8_t *data, int32_t len);
CIRKU_IMPORT(tcp_available) int32_t cirku_tcp_available(int32_t h);
CIRKU_IMPORT(tcp_read) int32_t cirku_tcp_read(int32_t h, uint8_t *buf, int32_t cap);
CIRKU_IMPORT(tcp_connected) int32_t cirku_tcp_connected(int32_t h);
CIRKU_IMPORT(tcp_stop) void cirku_tcp_stop(int32_t h);

#ifdef __cplusplus
}
#endif
