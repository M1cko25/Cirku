// Takes one photo, saves it on the SD card, reads it back and checks it (9.3 test sketch).
#include "esp_camera.h"
#include "SD_MMC.h"

static bool startCamera() {
  camera_config_t c = {};
  c.ledc_channel = LEDC_CHANNEL_0;
  c.ledc_timer = LEDC_TIMER_0;
  c.pin_d0 = 5; c.pin_d1 = 18; c.pin_d2 = 19; c.pin_d3 = 21;
  c.pin_d4 = 36; c.pin_d5 = 39; c.pin_d6 = 34; c.pin_d7 = 35;
  c.pin_xclk = 0; c.pin_pclk = 22; c.pin_vsync = 25; c.pin_href = 23;
  c.pin_sccb_sda = 26; c.pin_sccb_scl = 27; c.pin_pwdn = 32; c.pin_reset = -1;
  c.xclk_freq_hz = 20000000;
  c.pixel_format = PIXFORMAT_JPEG;
  c.frame_size = FRAMESIZE_VGA;
  c.jpeg_quality = 10;
  c.fb_count = 1;
  return esp_camera_init(&c) == ESP_OK;
}

void setup() {
  Serial.begin(115200);
  if (!startCamera()) {
    Serial.println("camera failed");
    return;
  }
  sensor_t *s = esp_camera_sensor_get();
  s->set_framesize(s, FRAMESIZE_QVGA);
  s->set_quality(s, 8);
  s->set_vflip(s, 1);
  if (!SD_MMC.begin()) {
    Serial.println("sd failed");
    return;
  }
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("no frame");
    return;
  }
  Serial.printf("frame %ux%u %u bytes\n", (unsigned)fb->width, (unsigned)fb->height, (unsigned)fb->len);
  SD_MMC.mkdir("/photos");
  File f = SD_MMC.open("/photos/a.jpg", FILE_WRITE);
  f.write(fb->buf, fb->len);
  f.close();
  File keep = SD_MMC.open("/photos/keep.jpg", FILE_WRITE); // stays on the card for the test
  keep.write(fb->buf, fb->len);
  keep.close();
  File g = SD_MMC.open("/photos/a.jpg");
  size_t n = g.size();
  uint8_t head[2] = {0, 0};
  g.read(head, 2);
  size_t rest = 0;
  while (g.available()) {
    g.read();
    rest++;
  }
  g.close();
  Serial.printf("readback size=%u head=%02x%02x rest=%u same=%d\n", (unsigned)n, head[0], head[1],
                (unsigned)rest, n == fb->len);
  File log = SD_MMC.open("/log.txt", FILE_APPEND);
  log.println("one");
  log.close();
  log = SD_MMC.open("/log.txt", FILE_APPEND);
  log.println("two");
  log.close();
  File r = SD_MMC.open("/log.txt");
  Serial.print(r.readString());
  r.close();
  Serial.printf("exists=%d\n", SD_MMC.exists("/photos/a.jpg"));
  File dir = SD_MMC.open("/photos");
  File e = dir.openNextFile();
  Serial.printf("listed %s %u\n", e.name(), (unsigned)e.size());
  SD_MMC.remove("/photos/a.jpg");
  Serial.printf("after remove=%d\n", SD_MMC.exists("/photos/a.jpg"));
  esp_camera_fb_return(fb);
}

void loop() { delay(1000); }
