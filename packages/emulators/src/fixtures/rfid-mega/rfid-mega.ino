// RC522 reader with the stock MFRC522 library on a Mega: SDA on D53, SCK D52, MOSI D51, MISO D50, RST D5.
#include <SPI.h>
#include <MFRC522.h>

#define SS_PIN 53
#define RST_PIN 5

MFRC522 rfid(SS_PIN, RST_PIN);
MFRC522::MIFARE_Key key;
const byte BLOCK = 4;

void printHex(const byte *data, byte len) {
  for (byte i = 0; i < len; i++) {
    if (data[i] < 0x10) Serial.print("0");
    Serial.print(data[i], HEX);
    if (i + 1 < len) Serial.print(" ");
  }
}

void setup() {
  Serial.begin(115200);
  SPI.begin();
  rfid.PCD_Init();
  for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF;
  Serial.print("chip ");
  Serial.println(rfid.PCD_ReadRegister(MFRC522::VersionReg), HEX);
  Serial.println("ready");
}

// Prints the UID and type, reads block 4, writes a counter into it, then halts the card.
void loop() {
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  Serial.print("uid ");
  printHex(rfid.uid.uidByte, rfid.uid.size);
  Serial.println();
  Serial.println(rfid.PICC_GetTypeName(rfid.PICC_GetType(rfid.uid.sak)));

  MFRC522::StatusCode st =
      rfid.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, BLOCK, &key, &rfid.uid);
  if (st == MFRC522::STATUS_OK) {
    byte buffer[18];
    byte size = sizeof(buffer);
    st = rfid.MIFARE_Read(BLOCK, buffer, &size);
    if (st == MFRC522::STATUS_OK) {
      Serial.print("visits ");
      Serial.println(buffer[0]);
      buffer[0]++;
      st = rfid.MIFARE_Write(BLOCK, buffer, 16);
    }
  }
  Serial.print("status ");
  Serial.println(rfid.GetStatusCodeName(st));
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();
}
