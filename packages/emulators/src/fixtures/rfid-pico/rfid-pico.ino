// RC522 reader with the stock MFRC522 library: SDA on GP17, SCK GP18, MOSI GP19, MISO GP16, RST GP20. Prints on Serial1 (GP0).
#include <SPI.h>
#include <MFRC522.h>

#define SS_PIN 17
#define RST_PIN 20

MFRC522 rfid(SS_PIN, RST_PIN);
MFRC522::MIFARE_Key key;
const byte BLOCK = 4;

void printHex(const byte *data, byte len) {
  for (byte i = 0; i < len; i++) {
    if (data[i] < 0x10) Serial1.print("0");
    Serial1.print(data[i], HEX);
    if (i + 1 < len) Serial1.print(" ");
  }
}

void setup() {
  Serial1.begin(115200);
  SPI.begin();
  rfid.PCD_Init();
  for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF;
  Serial1.print("chip ");
  Serial1.println(rfid.PCD_ReadRegister(MFRC522::VersionReg), HEX);
  Serial1.println("ready");
}

// Prints the UID and type, reads block 4, writes a counter into it, then halts the card.
void loop() {
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  Serial1.print("uid ");
  printHex(rfid.uid.uidByte, rfid.uid.size);
  Serial1.println();
  Serial1.println(rfid.PICC_GetTypeName(rfid.PICC_GetType(rfid.uid.sak)));

  MFRC522::StatusCode st =
      rfid.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, BLOCK, &key, &rfid.uid);
  if (st == MFRC522::STATUS_OK) {
    byte buffer[18];
    byte size = sizeof(buffer);
    st = rfid.MIFARE_Read(BLOCK, buffer, &size);
    if (st == MFRC522::STATUS_OK) {
      Serial1.print("visits ");
      Serial1.println(buffer[0]);
      buffer[0]++;
      st = rfid.MIFARE_Write(BLOCK, buffer, 16);
    }
  }
  Serial1.print("status ");
  Serial1.println(rfid.GetStatusCodeName(st));
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();
}
