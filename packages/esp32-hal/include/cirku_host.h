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
// PWM on an output pin: duty 0..1, for `ms` milliseconds (0 = until the pin is written again).
CIRKU_IMPORT(pwm_write) void cirku_pwm_write(int32_t pin, double hz, double duty, int32_t ms);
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

// Full-duplex transfer of len bytes on the SPI bus made of these GPIOs; the chip select is a GPIO.
CIRKU_IMPORT(spi)
void cirku_spi(int32_t sck, int32_t miso, int32_t mosi, const uint8_t *wbuf, uint8_t *rbuf,
               int32_t len);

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
// Server side (WiFiServer): listen on a port of this board; accept returns a connection handle
// (usable with tcp_write/tcp_read/tcp_available/tcp_connected/tcp_stop) or -1 when none waits.
CIRKU_IMPORT(tcp_listen) int32_t cirku_tcp_listen(int32_t port);
CIRKU_IMPORT(tcp_accept) int32_t cirku_tcp_accept(int32_t h);
CIRKU_IMPORT(tcp_unlisten) void cirku_tcp_unlisten(int32_t h);

// Camera (ESP32-CAM, ADR-095). init returns an esp_err_t (0 = ok, 0x105 = sensor not found).
// param ids for cam_set: 1 framesize, 2 quality, 3 vflip, 4 hmirror, 5 special_effect, 6 brightness,
// 7 contrast, 8 saturation, 9 other.
CIRKU_IMPORT(cam_init)
int32_t cirku_cam_init(int32_t framesize, int32_t quality, int32_t pixformat, int32_t pins_ok);
CIRKU_IMPORT(cam_deinit) void cirku_cam_deinit(void);
CIRKU_IMPORT(cam_set) int32_t cirku_cam_set(int32_t param, int32_t value);
// Waits for the next frame. Returns its length (0 = no picture, -1 = not initialised) and fills
// info[0..3] = width, height, pixel format, frame index; cam_copy then copies the bytes.
CIRKU_IMPORT(cam_capture) int32_t cirku_cam_capture(int32_t *info);
CIRKU_IMPORT(cam_copy) int32_t cirku_cam_copy(uint8_t *buf, int32_t cap);

// Virtual SD card (SD_MMC / SD). mode for sd_open: 0 read, 1 write (truncate), 2 append.
CIRKU_IMPORT(sd_begin) int32_t cirku_sd_begin(void);
CIRKU_IMPORT(sd_end) void cirku_sd_end(void);
CIRKU_IMPORT(sd_total) int64_t cirku_sd_total(void);
CIRKU_IMPORT(sd_used) int64_t cirku_sd_used(void);
CIRKU_IMPORT(sd_exists) int32_t cirku_sd_exists(const char *path);
CIRKU_IMPORT(sd_remove) int32_t cirku_sd_remove(const char *path);
CIRKU_IMPORT(sd_mkdir) int32_t cirku_sd_mkdir(const char *path);
CIRKU_IMPORT(sd_rmdir) int32_t cirku_sd_rmdir(const char *path);
// Returns a handle, -1 on failure, -2 if the path is a folder.
CIRKU_IMPORT(sd_open) int32_t cirku_sd_open(const char *path, int32_t mode);
CIRKU_IMPORT(sd_size) int32_t cirku_sd_size(int32_t h);
CIRKU_IMPORT(sd_read) int32_t cirku_sd_read(int32_t h, uint8_t *buf, int32_t cap);
CIRKU_IMPORT(sd_write) int32_t cirku_sd_write(int32_t h, const uint8_t *buf, int32_t len);
CIRKU_IMPORT(sd_seek) int32_t cirku_sd_seek(int32_t h, int32_t pos);
CIRKU_IMPORT(sd_flush) void cirku_sd_flush(int32_t h);
CIRKU_IMPORT(sd_close) void cirku_sd_close(int32_t h);
CIRKU_IMPORT(sd_list) int32_t cirku_sd_list(const char *path);
// Next folder entry: copies its name, info = {is_directory, size}. 1 = got one, 0 = no more.
CIRKU_IMPORT(sd_next) int32_t cirku_sd_next(int32_t h, char *name, int32_t cap, int32_t *info);

#ifdef __cplusplus
}
#endif
