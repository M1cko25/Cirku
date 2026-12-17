// Cirku ESP32 HAL: HTTPClient (Arduino-ESP32 API) on the simulated network.
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <WiFi.h>

#define HTTPC_ERROR_CONNECTION_REFUSED (-1)
#define HTTPC_ERROR_SEND_HEADER_FAILED (-2)
#define HTTPC_ERROR_SEND_PAYLOAD_FAILED (-3)
#define HTTPC_ERROR_NOT_CONNECTED (-4)
#define HTTPC_ERROR_CONNECTION_LOST (-5)
#define HTTPC_ERROR_NO_STREAM (-6)
#define HTTPC_ERROR_NO_HTTP_SERVER (-7)
#define HTTPC_ERROR_TOO_LESS_RAM (-8)
#define HTTPC_ERROR_ENCODING (-9)
#define HTTPC_ERROR_STREAM_WRITE (-10)
#define HTTPC_ERROR_READ_TIMEOUT (-11)

enum t_http_codes {
  HTTP_CODE_OK = 200,
  HTTP_CODE_CREATED = 201,
  HTTP_CODE_NO_CONTENT = 204,
  HTTP_CODE_MOVED_PERMANENTLY = 301,
  HTTP_CODE_BAD_REQUEST = 400,
  HTTP_CODE_UNAUTHORIZED = 401,
  HTTP_CODE_FORBIDDEN = 403,
  HTTP_CODE_NOT_FOUND = 404,
  HTTP_CODE_INTERNAL_SERVER_ERROR = 500,
};

class HTTPClient {
public:
  bool begin(const String &url) {
    url_ = url;
    headers_ = "";
    return url.startsWith("http://") || url.startsWith("https://");
  }
  bool begin(WiFiClient &, const String &url) { return begin(url); }
  bool begin(const String &host, uint16_t port, const String &path) {
    return begin(String("http://") + host + ":" + String((unsigned int)port) + path);
  }
  void end() { body_ = ""; }
  void addHeader(const String &name, const String &value) {
    headers_ += name + ": " + value + "\n";
  }
  void setTimeout(uint16_t ms) { timeoutMs_ = ms; }
  void setConnectTimeout(int32_t ms) {}
  void setReuse(bool) {}
  int GET() { return sendRequest("GET"); }
  int POST(const String &body) { return sendRequest("POST", body); }
  int POST(uint8_t *body, size_t n) { return sendRequest("POST", body, n); }
  int PUT(const String &body) { return sendRequest("PUT", body); }
  int PATCH(const String &body) { return sendRequest("PATCH", body); }
  int sendRequest(const char *method, const String &body = String()) {
    return sendRequest(method, (const uint8_t *)body.c_str(), body.length());
  }
  int sendRequest(const char *method, const uint8_t *body, size_t n);
  String getString() { return body_; }
  int getSize() { return (int)body_.length(); }
  bool connected() { return false; }
  static String errorToString(int error);

private:
  String url_;
  String headers_;
  String body_;
  uint16_t timeoutMs_ = 5000;
};
