// Ethernet shield HTTP client: DHCP + DNS, GET /time from the built-in HTTP mock (Cirku fixture).
#include <SPI.h>
#include <Ethernet.h>

byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0xEF};
EthernetClient client;

void setup() {
  Serial.begin(9600);
  if (Ethernet.begin(mac) == 0) {
    Serial.println("DHCP failed");
    for (;;) {}
  }
  Serial.println(Ethernet.localIP());
  if (client.connect("api.cirku.local", 80)) {
    client.println("GET /time HTTP/1.1");
    client.println("Host: api.cirku.local");
    client.println("Connection: close");
    client.println();
  } else {
    Serial.println("connect failed");
  }
}

void loop() {
  while (client.available()) Serial.write(client.read());
  if (!client.connected()) {
    client.stop();
    Serial.println();
    Serial.println("done");
    for (;;) {}
  }
}
