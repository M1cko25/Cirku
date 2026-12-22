/**
 * `mfrc522` for the Pi (the API of the pip package of that name): `MFRC522` talks to the RC522 over
 * `spidev`, `SimpleMFRC522` reads and writes a text on a card. Written for Cirku from the MFRC522
 * and MIFARE Classic datasheets. Wiring of the pip package: SDA on CE0 (GPIO8), RST on GPIO25.
 */
export const MFRC522_PY = String.raw`
"""mfrc522 for Cirku: MFRC522 and SimpleMFRC522, as in the pip package."""
import time

import RPi.GPIO as GPIO
import spidev


class MFRC522:
    MAX_LEN = 16

    PCD_IDLE = 0x00
    PCD_AUTHENT = 0x0E
    PCD_RECEIVE = 0x08
    PCD_TRANSMIT = 0x04
    PCD_TRANSCEIVE = 0x0C
    PCD_RESETPHASE = 0x0F
    PCD_CALCCRC = 0x03

    PICC_REQIDL = 0x26
    PICC_REQALL = 0x52
    PICC_ANTICOLL = 0x93
    PICC_SElECTTAG = 0x93
    PICC_SELECTTAG = 0x93
    PICC_AUTHENT1A = 0x60
    PICC_AUTHENT1B = 0x61
    PICC_READ = 0x30
    PICC_WRITE = 0xA0
    PICC_DECREMENT = 0xC0
    PICC_INCREMENT = 0xC1
    PICC_RESTORE = 0xC2
    PICC_TRANSFER = 0xB0
    PICC_HALT = 0x50

    MI_OK = 0
    MI_NOTAGERR = 1
    MI_ERR = 2

    CommandReg = 0x01
    CommIEnReg = 0x02
    CommIrqReg = 0x04
    DivIrqReg = 0x05
    ErrorReg = 0x06
    Status2Reg = 0x08
    FIFODataReg = 0x09
    FIFOLevelReg = 0x0A
    ControlReg = 0x0C
    BitFramingReg = 0x0D
    ModeReg = 0x11
    TxControlReg = 0x14
    TxAutoReg = 0x15
    CRCResultRegM = 0x21
    CRCResultRegL = 0x22
    TModeReg = 0x2A
    TPrescalerReg = 0x2B
    TReloadRegH = 0x2C
    TReloadRegL = 0x2D
    VersionReg = 0x37

    def __init__(self, bus=0, device=0, spd=1000000, pin_mode=GPIO.BOARD, pin_rst=-1, debugLevel='WARNING'):
        self.spi = spidev.SpiDev()
        self.spi.open(bus, device)
        self.spi.max_speed_hz = spd
        mode = GPIO.getmode()
        if mode is None:
            GPIO.setmode(pin_mode)
            mode = pin_mode
        if pin_rst == -1:
            pin_rst = 25 if mode == GPIO.BCM else 22
        GPIO.setup(pin_rst, GPIO.OUT)
        GPIO.output(pin_rst, 1)
        self.MFRC522_Init()

    # -- chip ---------------------------------------------------------------

    def MFRC522_Reset(self):
        self.Write_MFRC522(self.CommandReg, self.PCD_RESETPHASE)

    def Write_MFRC522(self, addr, val):
        self.spi.xfer2([(addr << 1) & 0x7E, val])

    def Read_MFRC522(self, addr):
        return self.spi.xfer2([((addr << 1) & 0x7E) | 0x80, 0])[1]

    def Close_MFRC522(self):
        self.spi.close()
        GPIO.cleanup()

    def SetBitMask(self, reg, mask):
        self.Write_MFRC522(reg, self.Read_MFRC522(reg) | mask)

    def ClearBitMask(self, reg, mask):
        self.Write_MFRC522(reg, self.Read_MFRC522(reg) & (~mask & 0xFF))

    def AntennaOn(self):
        if self.Read_MFRC522(self.TxControlReg) & 0x03 != 0x03:
            self.SetBitMask(self.TxControlReg, 0x03)

    def AntennaOff(self):
        self.ClearBitMask(self.TxControlReg, 0x03)

    def MFRC522_Init(self):
        self.MFRC522_Reset()
        # Timer: 25 us steps, 25 ms until a silent card counts as no card.
        self.Write_MFRC522(self.TModeReg, 0x80)
        self.Write_MFRC522(self.TPrescalerReg, 0xA9)
        self.Write_MFRC522(self.TReloadRegH, 0x03)
        self.Write_MFRC522(self.TReloadRegL, 0xE8)
        self.Write_MFRC522(self.TxAutoReg, 0x40)
        self.Write_MFRC522(self.ModeReg, 0x3D)
        self.AntennaOn()

    def MFRC522_ToCard(self, command, sendData):
        """Send a command to the card: (status, answer bytes, answer length in bits)."""
        done = 0x10 if command == self.PCD_AUTHENT else 0x30
        self.Write_MFRC522(self.CommandReg, self.PCD_IDLE)
        self.Write_MFRC522(self.CommIrqReg, 0x7F)
        self.Write_MFRC522(self.FIFOLevelReg, 0x80)
        for b in sendData:
            self.Write_MFRC522(self.FIFODataReg, b)
        self.Write_MFRC522(self.CommandReg, command)
        if command == self.PCD_TRANSCEIVE:
            self.SetBitMask(self.BitFramingReg, 0x80)

        irq = 0
        for _ in range(2000):
            irq = self.Read_MFRC522(self.CommIrqReg)
            if irq & (0x01 | done):
                break
        self.ClearBitMask(self.BitFramingReg, 0x80)

        if not irq & (0x01 | done) or self.Read_MFRC522(self.ErrorReg) & 0x1B:
            return self.MI_ERR, [], 0
        if irq & 0x01 and not irq & done:
            return self.MI_NOTAGERR, [], 0
        back, bits = [], 0
        if command == self.PCD_TRANSCEIVE:
            n = self.Read_MFRC522(self.FIFOLevelReg)
            last = self.Read_MFRC522(self.ControlReg) & 0x07
            bits = (n - 1) * 8 + last if last else n * 8
            back = [self.Read_MFRC522(self.FIFODataReg) for _ in range(min(max(n, 1), self.MAX_LEN))]
        return self.MI_OK, back, bits

    def CalulateCRC(self, pIndata):
        self.Write_MFRC522(self.CommandReg, self.PCD_IDLE)
        self.Write_MFRC522(self.DivIrqReg, 0x04)
        self.Write_MFRC522(self.FIFOLevelReg, 0x80)
        for b in pIndata:
            self.Write_MFRC522(self.FIFODataReg, b)
        self.Write_MFRC522(self.CommandReg, self.PCD_CALCCRC)
        for _ in range(255):
            if self.Read_MFRC522(self.DivIrqReg) & 0x04:
                break
        return [self.Read_MFRC522(self.CRCResultRegL), self.Read_MFRC522(self.CRCResultRegM)]

    # -- card ---------------------------------------------------------------

    def MFRC522_Request(self, reqMode):
        self.Write_MFRC522(self.BitFramingReg, 0x07)
        status, back, bits = self.MFRC522_ToCard(self.PCD_TRANSCEIVE, [reqMode])
        if status != self.MI_OK or bits != 0x10:
            status = self.MI_ERR
        return status, bits

    def MFRC522_Anticoll(self):
        """(status, the 4 UID bytes and their check byte)."""
        self.Write_MFRC522(self.BitFramingReg, 0x00)
        status, back, _ = self.MFRC522_ToCard(self.PCD_TRANSCEIVE, [self.PICC_ANTICOLL, 0x20])
        if status == self.MI_OK:
            if len(back) != 5 or back[0] ^ back[1] ^ back[2] ^ back[3] != back[4]:
                status = self.MI_ERR
        return status, back

    def MFRC522_SelectTag(self, serNum):
        buf = [self.PICC_SELECTTAG, 0x70] + list(serNum[:5])
        buf += self.CalulateCRC(buf)
        status, back, bits = self.MFRC522_ToCard(self.PCD_TRANSCEIVE, buf)
        return back[0] if status == self.MI_OK and bits == 0x18 else 0

    def MFRC522_Auth(self, authMode, BlockAddr, Sectorkey, serNum):
        buf = [authMode, BlockAddr] + list(Sectorkey) + list(serNum[:4])
        status, _, _ = self.MFRC522_ToCard(self.PCD_AUTHENT, buf)
        if status != self.MI_OK or not self.Read_MFRC522(self.Status2Reg) & 0x08:
            return self.MI_ERR
        return self.MI_OK

    def MFRC522_StopCrypto1(self):
        self.ClearBitMask(self.Status2Reg, 0x08)

    def MFRC522_Read(self, blockAddr):
        """The 16 bytes of a block, or None."""
        buf = [self.PICC_READ, blockAddr]
        buf += self.CalulateCRC(buf)
        status, back, _ = self.MFRC522_ToCard(self.PCD_TRANSCEIVE, buf)
        return back if status == self.MI_OK and len(back) == 16 else None

    def _acked(self, buf):
        status, back, bits = self.MFRC522_ToCard(self.PCD_TRANSCEIVE, buf + self.CalulateCRC(buf))
        return status == self.MI_OK and bits == 4 and back[0] & 0x0F == 0x0A

    def MFRC522_Write(self, blockAddr, writeData):
        data = list(writeData[:16])
        if self._acked([self.PICC_WRITE, blockAddr]):
            return self.MI_OK if self._acked(data) else self.MI_ERR
        return self.MI_ERR

    def MFRC522_DumpClassic1K(self, key, uid):
        for block in range(64):
            if self.MFRC522_Auth(self.PICC_AUTHENT1A, block, key, uid) != self.MI_OK:
                print('Authentication error')
                continue
            print('Sector %d %s' % (block, self.MFRC522_Read(block)))


class SimpleMFRC522:
    KEY = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]
    BLOCK_ADDRS = [8, 9, 10]

    def __init__(self):
        self.READER = MFRC522()

    def _wait(self, attempt):
        while True:
            result = attempt()
            if result[0]:
                return result
            time.sleep(0.01)

    def read(self):
        """Wait for a card: (id, text)."""
        return self._wait(self.read_no_block)

    def read_id(self):
        return self._wait(lambda: (self.read_id_no_block(),))[0]

    def write(self, text):
        """Wait for a card and write up to 48 characters: (id, text)."""
        return self._wait(lambda: self.write_no_block(text))

    def _find(self):
        status, _ = self.READER.MFRC522_Request(self.READER.PICC_REQIDL)
        if status != self.READER.MI_OK:
            return None
        status, uid = self.READER.MFRC522_Anticoll()
        return uid if status == self.READER.MI_OK else None

    def read_id_no_block(self):
        uid = self._find()
        return None if uid is None else self.uid_to_num(uid)

    def _open(self):
        uid = self._find()
        if uid is None:
            return None, False
        self.READER.MFRC522_SelectTag(uid)
        status = self.READER.MFRC522_Auth(self.READER.PICC_AUTHENT1A, 11, self.KEY, uid)
        return self.uid_to_num(uid), status == self.READER.MI_OK

    def read_no_block(self):
        num, ok = self._open()
        text = '' if num is not None else None
        if ok:
            data = []
            for block in self.BLOCK_ADDRS:
                data += self.READER.MFRC522_Read(block) or []
            text = ''.join(chr(b) for b in data)
        self.READER.MFRC522_StopCrypto1()
        return num, text

    def write_no_block(self, text):
        num, ok = self._open()
        if num is None:
            return None, None
        size = len(self.BLOCK_ADDRS) * 16
        padded = text.ljust(size)[:size]
        if ok:
            data = bytearray(padded.encode('ascii', 'replace'))
            for i, block in enumerate(self.BLOCK_ADDRS):
                self.READER.MFRC522_Write(block, data[i * 16:(i + 1) * 16])
        self.READER.MFRC522_StopCrypto1()
        return num, padded

    def uid_to_num(self, uid):
        n = 0
        for b in uid[:5]:
            n = n * 256 + b
        return n
`
