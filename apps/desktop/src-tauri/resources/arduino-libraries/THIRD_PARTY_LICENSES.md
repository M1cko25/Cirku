# Vendored Arduino Libraries — Third-Party Licenses

Cirku bundles the following open-source Arduino libraries for offline compilation (GPL-3.0 compatible, ADR-014):

| Library | Version | SPDX License | Upstream |
|---|---|---|---|
| DHT sensor library | 1.4.7 | MIT | https://github.com/adafruit/DHT-sensor-library |
| Adafruit Unified Sensor | 1.2.0 | Apache-2.0 | https://github.com/adafruit/Adafruit_Sensor |
| Adafruit SSD1306 | 2.5.18 | BSD-3-Clause | https://github.com/adafruit/Adafruit_SSD1306 |
| Adafruit GFX Library | 2.0.1 | BSD-2-Clause | https://github.com/adafruit/Adafruit-GFX-Library |
| Adafruit BusIO | 1.17.4 | MIT | https://github.com/adafruit/Adafruit_BusIO |
| MFRC522 | 1.4.12 | Unlicense (public domain) | https://github.com/miguelbalboa/rfid |
| Servo | 1.3.0 | LGPL-2.1-or-later | https://github.com/arduino-libraries/Servo |
| LiquidCrystal | 1.0.7 | LGPL-2.1-or-later | https://github.com/arduino-libraries/LiquidCrystal |
| Stepper | 1.1.3 | LGPL-2.1-or-later | https://github.com/arduino-libraries/Stepper |
| TM1637 | 1.2.0 | LGPL-2.1-or-later (source headers; the LICENSE file is the LGPL-3.0 text) | https://github.com/avishorp/TM1637 |
| Adafruit NeoPixel | 1.12.5 | LGPL-3.0-only | https://github.com/adafruit/Adafruit_NeoPixel |
| LiquidCrystal_I2C (Cirku) | 1.1.4-cirku1 | LGPL-2.1-or-later | derived from https://github.com/arduino-libraries/LiquidCrystal |

Each library subdirectory retains its original upstream `license.txt` / `LICENSE` file and `library.properties`. LiquidCrystal and Stepper ship no separate licence file; their licence text is in their `README.adoc` and source headers (LGPL-2.1 or later, which may be used under GPL-3.0).

`LiquidCrystal_I2C` was written for Cirku from the LGPL Arduino LiquidCrystal library and has the same class and methods as the popular `LiquidCrystal_I2C` (Frank de Brabander and forks). Those copies ship no licence text, so they are not bundled.
