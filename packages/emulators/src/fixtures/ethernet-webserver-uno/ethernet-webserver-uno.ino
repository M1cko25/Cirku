// Ethernet shield web server: DHCP, answers every HTTP request with a small page (Cirku fixture).
#include <SPI.h>
#include <Ethernet.h>

byte mac[] = {0xDE, 0xAD, 0xBE, 0xEF, 0xFE, 0xED};
EthernetServer server(80);

void setup() {
  Serial.begin(9600);
  if (Ethernet.begin(mac, 4000, 1000) == 0) {
    Serial.println("DHCP failed");
    for (;;) {}
  }
  server.begin();
  Serial.print("IP ");
  Serial.println(Ethernet.localIP());
}

void loop() {
  EthernetClient client = server.available();
  if (!client) return;
  boolean blank = true;
  while (client.connected()) {
    if (!client.available()) continue;
    char c = client.read();
    if (c == '\n' && blank) {
      client.println("HTTP/1.1 200 OK");
      client.println("Content-Type: text/html");
      client.println("Connection: close");
      client.println();
      client.print("<html><body>Hello from Cirku A0=");
      client.print(analogRead(A0));
      client.println("</body></html>");
      break;
    }
    if (c == '\n') blank = true;
    else if (c != '\r') blank = false;
  }
  delay(1);
  client.stop();
  Serial.println("served");
}
