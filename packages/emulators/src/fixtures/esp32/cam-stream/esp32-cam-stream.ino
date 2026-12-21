// ESP32-CAM streaming server in the style of Arduino's "CameraWebServer" example (Cirku, ADR-095).
//
//   /         a page with the live picture
//   /stream   MJPEG (multipart/x-mixed-replace), open it in the virtual browser or any HTTP client
//   /capture  one JPEG
//   /save     stores one JPEG on the SD card as /photos/photo<N>.jpg
//
// Build for the ESP32-CAM (AI-Thinker pins). The camera needs the exact pin map below: with another
// map the sensor is not found (error 0x105), as on the real board.
#include <WiFi.h>
#include <WebServer.h>
#include "esp_camera.h"
#include "SD_MMC.h"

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

const char *ssid = "Cirku";
const char *password = "";

WebServer server(80);
int photoCount = 0;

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
    if (sent == 0) break; // the viewer went away
  }
}

void handleSave() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    server.send(500, "text/plain", "Camera capture failed");
    return;
  }
  SD_MMC.mkdir("/photos");
  String path = String("/photos/photo") + String(++photoCount) + ".jpg";
  File file = SD_MMC.open(path.c_str(), FILE_WRITE);
  if (!file) {
    esp_camera_fb_return(fb);
    server.send(500, "text/plain", "SD card write failed");
    return;
  }
  file.write(fb->buf, fb->len);
  file.close();
  Serial.printf("Saved %s (%u bytes)\n", path.c_str(), (unsigned)fb->len);
  esp_camera_fb_return(fb);
  server.send(200, "text/plain", String("Saved ") + path);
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
  sensor_t *s = esp_camera_sensor_get();
  s->set_vflip(s, 0);

  if (SD_MMC.begin()) Serial.println("SD card ready");

  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.print("Camera Ready! Use http://");
  Serial.print(WiFi.localIP());
  Serial.println(" to connect");

  server.on("/", handleRoot);
  server.on("/capture", handleCapture);
  server.on("/stream", handleStream);
  server.on("/save", handleSave);
  server.begin();
}

void loop() {
  server.handleClient();
  delay(2);
}
