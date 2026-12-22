/** `smbus`/`smbus2` (I2C bus 1), `spidev` and `serial` (pyserial) on the simulated Pi (ADR-047). */

export const SMBUS2_PY = String.raw`
"""smbus2 for Cirku: I2C bus 1 (GPIO2 SDA, GPIO3 SCL) of the simulated Pi."""
import cirku

__version__ = '0.5.1 (Cirku)'


def _xfer(addr, write=(), read=0):
    r = cirku.call('i2c', addr=int(addr), write=[int(b) & 0xff for b in write], read=int(read))
    if not r.get('ack'):
        raise OSError(121, 'Remote I/O error')
    return r.get('data', [])


class i2c_msg:
    def __init__(self, addr, flags, data):
        self.addr = addr
        self.flags = flags
        self.buf = list(data)
        self.len = len(self.buf)

    @staticmethod
    def read(address, length):
        return i2c_msg(address, 1, [0] * length)

    @staticmethod
    def write(address, buf):
        if isinstance(buf, str):
            buf = buf.encode()
        return i2c_msg(address, 0, list(buf))

    def __iter__(self):
        return iter(self.buf)

    def __len__(self):
        return self.len

    def __bytes__(self):
        return bytes(self.buf)


class SMBus:
    def __init__(self, bus=None, force=False):
        self.fd = None
        if bus is not None:
            self.open(bus)

    def open(self, bus):
        if bus not in (1, '/dev/i2c-1'):
            raise FileNotFoundError(2, "No such file or directory: '/dev/i2c-%s'" % bus)
        self.fd = 1

    def close(self):
        self.fd = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _check(self):
        if self.fd is None:
            raise OSError(9, 'Bad file descriptor')

    def write_quick(self, i2c_addr, force=None):
        self._check()
        _xfer(i2c_addr)

    def read_byte(self, i2c_addr, force=None):
        self._check()
        return _xfer(i2c_addr, (), 1)[0]

    def write_byte(self, i2c_addr, value, force=None):
        self._check()
        _xfer(i2c_addr, [value])

    def read_byte_data(self, i2c_addr, register, force=None):
        self._check()
        _xfer(i2c_addr, [register])
        return _xfer(i2c_addr, (), 1)[0]

    def write_byte_data(self, i2c_addr, register, value, force=None):
        self._check()
        _xfer(i2c_addr, [register, value])

    def read_word_data(self, i2c_addr, register, force=None):
        self._check()
        _xfer(i2c_addr, [register])
        lo, hi = _xfer(i2c_addr, (), 2)
        return lo | (hi << 8)

    def write_word_data(self, i2c_addr, register, value, force=None):
        self._check()
        _xfer(i2c_addr, [register, value & 0xff, (value >> 8) & 0xff])

    def read_i2c_block_data(self, i2c_addr, register, length, force=None):
        self._check()
        _xfer(i2c_addr, [register])
        return list(_xfer(i2c_addr, (), length))

    def write_i2c_block_data(self, i2c_addr, register, data, force=None):
        self._check()
        _xfer(i2c_addr, [register] + list(data))

    def read_block_data(self, i2c_addr, register, force=None):
        return self.read_i2c_block_data(i2c_addr, register, 32)

    def write_block_data(self, i2c_addr, register, data, force=None):
        self.write_i2c_block_data(i2c_addr, register, [len(data)] + list(data))

    def i2c_rdwr(self, *msgs):
        self._check()
        for m in msgs:
            if m.flags & 1:
                m.buf = list(_xfer(m.addr, (), m.len))
            else:
                _xfer(m.addr, m.buf)
`

export const SMBUS_PY = String.raw`
"""smbus (python-smbus) for Cirku, on top of smbus2."""
from smbus2 import SMBus
`

export const SPIDEV_PY = String.raw`
"""spidev for Cirku: SPI0 (GPIO11/10/9, CE0 GPIO8, CE1 GPIO7). MISO reads 0xFF when nothing answers."""
import cirku


class SpiDev:
    def __init__(self, bus=None, device=None):
        self.bus = None
        self.device = None
        self.max_speed_hz = 500000
        self.mode = 0
        self.bits_per_word = 8
        self.lsbfirst = False
        self.cshigh = False
        self.no_cs = False
        if bus is not None:
            self.open(bus, device or 0)

    def open(self, bus, device):
        if bus not in (0, 1):
            raise FileNotFoundError(2, "No such file or directory: '/dev/spidev%s.%s'" % (bus, device))
        self.bus, self.device = bus, device

    def close(self):
        self.bus = self.device = None

    def xfer(self, data, speed_hz=0, delay_usec=0, bits_per_word=0):
        if self.bus is None:
            raise OSError(9, 'Bad file descriptor')
        cs = None if self.no_cs else self.device
        return list(cirku.call('spi', bus=self.bus, cs=cs, data=[int(b) & 0xff for b in data])['data'])

    xfer2 = xfer
    xfer3 = xfer

    def readbytes(self, n):
        return self.xfer([0] * n)

    def writebytes(self, data):
        self.xfer(data)

    writebytes2 = writebytes
`

export const SERIAL_PY = String.raw`
"""pyserial for Cirku: /dev/serial0 (ttyS0, ttyAMA0) is the UART on GPIO14 (TX) / GPIO15 (RX)."""
import cirku

__version__ = '3.5 (Cirku)'
PARITY_NONE = 'N'
STOPBITS_ONE = 1
EIGHTBITS = 8
_PORTS = ('/dev/serial0', '/dev/ttyS0', '/dev/ttyAMA0', '/dev/serial1')
_UART = 1


class SerialException(IOError):
    pass


class SerialTimeoutException(SerialException):
    pass


class Serial:
    def __init__(self, port=None, baudrate=9600, bytesize=8, parity='N', stopbits=1, timeout=None,
                 xonxoff=False, rtscts=False, write_timeout=None, dsrdtr=False, **kw):
        self.port = port
        self.baudrate = baudrate
        self.timeout = timeout
        self.is_open = False
        if port is not None:
            self.open()

    def open(self):
        if self.port not in _PORTS:
            raise SerialException("could not open port %s: No such file or directory" % self.port)
        self.is_open = True

    def close(self):
        self.is_open = False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    @property
    def in_waiting(self):
        return cirku.call('uart_available', port=_UART)['n']

    def inWaiting(self):
        return self.in_waiting

    def _byte_time(self):
        return 10.0 / max(1, self.baudrate)

    def write(self, data):
        if isinstance(data, str):
            raise TypeError('unicode strings are not supported, please encode to bytes: %r' % data)
        data = bytes(data)
        cirku.call('uart_write', port=_UART, data=list(data))
        cirku.sleep(len(data) * self._byte_time())
        return len(data)

    def flush(self):
        pass

    def reset_input_buffer(self):
        cirku.call('uart_read', port=_UART, max=1 << 20)

    def read(self, size=1):
        out = bytearray()
        deadline = None if self.timeout is None else cirku.now_ns() + int(self.timeout * 1e9)
        while len(out) < size:
            got = cirku.call('uart_read', port=_UART, max=size - len(out))['data']
            out.extend(got)
            if len(out) >= size:
                break
            if self.timeout == 0 or (deadline is not None and cirku.now_ns() >= deadline):
                break
            cirku.sleep(max(self._byte_time(), 0.001))
        return bytes(out)

    def read_until(self, expected=b'\n', size=None):
        out = bytearray()
        while size is None or len(out) < size:
            c = self.read(1)
            if not c:
                break
            out.extend(c)
            if out.endswith(expected):
                break
        return bytes(out)

    def readline(self, size=-1):
        return self.read_until(b'\n', None if size is None or size < 0 else size)

    def readlines(self):
        lines = []
        while True:
            line = self.readline()
            if not line:
                return lines
            lines.append(line)
`
