// Cirku ESP32 HAL: a small WebServer (Arduino-ESP32 API) on WiFiServer. Handles one request at a
// time from handleClient(); a handler may keep writing to client() (an MJPEG stream) as long as it
// likes. Request bodies and query strings are parsed; chunked uploads are not (ADR-095).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <WiFi.h>

enum HTTPMethod { HTTP_ANY, HTTP_GET, HTTP_POST, HTTP_PUT, HTTP_PATCH, HTTP_DELETE, HTTP_OPTIONS };

class WebServer {
public:
  typedef void (*THandlerFunction)(void);

  WebServer(int port = 80) : server_(port) {}
  void begin() { server_.begin(); }
  void begin(uint16_t port) { server_.begin(port); }
  void close() { server_.close(); }
  void stop() { server_.close(); }

  void on(const char *uri, THandlerFunction fn) { on(uri, HTTP_ANY, fn); }
  void on(const String &uri, THandlerFunction fn) { on(uri.c_str(), HTTP_ANY, fn); }
  void on(const char *uri, HTTPMethod method, THandlerFunction fn);
  void on(const String &uri, HTTPMethod method, THandlerFunction fn) {
    on(uri.c_str(), method, fn);
  }
  void onNotFound(THandlerFunction fn) { notFound_ = fn; }

  /** Takes one waiting connection, reads its request, runs the matching handler, closes it. */
  void handleClient();

  String uri() const { return uri_; }
  HTTPMethod method() const { return method_; }
  WiFiClient &client() { return client_; }
  bool hasArg(const String &name) const { return findArg(name.c_str()) >= 0; }
  String arg(const String &name) const;
  int args() const { return argCount_; }
  String header(const String &name) const;
  bool hasHeader(const String &name) const { return header(name).length() > 0; }
  String hostHeader() const { return header("Host"); }

  void sendHeader(const String &name, const String &value, bool = false) {
    extra_ += name + ": " + value + "\r\n";
  }
  void send(int code, const char *contentType, const String &content);
  void send(int code, const String &contentType, const String &content) {
    send(code, contentType.c_str(), content);
  }
  void send(int code, const char *contentType, const char *content) {
    send(code, contentType, String(content));
  }
  void send(int code, const __FlashStringHelper *contentType, const String &content) {
    send(code, reinterpret_cast<const char *>(contentType), content);
  }
  void send_P(int code, const char *contentType, const char *content) {
    send(code, contentType, String(content));
  }
  void send(int code) { send(code, "text/plain", String()); }
  /** Sends the status line and headers of a response whose body the handler then writes to client(). */
  void sendStreamHeaders(int code, const char *contentType, const char *extraHeaders = "");
  void sendContent(const String &content) { client_.write((const uint8_t *)content.c_str(), content.length()); }
  void sendContent(const char *content, size_t n) { client_.write((const uint8_t *)content, n); }

private:
  struct Route {
    String uri;
    HTTPMethod method;
    THandlerFunction fn;
  };
  static const int MAX_ROUTES = 16;
  static const int MAX_ARGS = 8;
  int findArg(const char *name) const;
  void parseQuery(const String &q);

  WiFiServer server_;
  WiFiClient client_;
  Route routes_[MAX_ROUTES];
  int routeCount_ = 0;
  THandlerFunction notFound_ = nullptr;
  String uri_;
  HTTPMethod method_ = HTTP_GET;
  String extra_;
  String headersText_;
  String argNames_[MAX_ARGS];
  String argValues_[MAX_ARGS];
  int argCount_ = 0;
};
