/**
 * Python stand-ins for the Pi HATs (9.14, ADR-094): `sense_hat` for the Sense HAT, and the
 * CircuitPython stack the motor driver HAT is used with (`board`, `busio`, `adafruit_pca9685`,
 * `adafruit_motor`, `adafruit_motorkit`). They talk to the HAT's chips over the I2C bus 1 shim
 * (`smbus2`) with the real register layouts, so `smbus2` code and the libraries see the same chips.
 */

/** Classic 5x7 font, ASCII 0x20..0x7E, five column bytes per glyph (bit 0 = top row). */
export const FONT_5X7: readonly string[] = [
  '0000000000',
  '00005f0000',
  '0007000700',
  '147f147f14',
  '242a7f2a12',
  '2313086462',
  '3649562050',
  '0005030000',
  '001c224100',
  '0041221c00',
  '2a1c7f1c2a',
  '08083e0808',
  '0050300000',
  '0808080808',
  '0060600000',
  '2010080402',
  '3e5149453e',
  '00427f4000',
  '4261514946',
  '2141454b31',
  '1814127f10',
  '2745454539',
  '3c4a494930',
  '0171090503',
  '3649494936',
  '064949291e',
  '0036360000',
  '0056360000',
  '0814224100',
  '1414141414',
  '0041221408',
  '0201510906',
  '324979413e',
  '7e1111117e',
  '7f49494936',
  '3e41414122',
  '7f4141221c',
  '7f49494941',
  '7f09090901',
  '3e41495148',
  '7f0808087f',
  '00417f4100',
  '2040413f01',
  '7f08142241',
  '7f40404040',
  '7f020c027f',
  '7f0408107f',
  '3e4141413e',
  '7f09090906',
  '3e4151215e',
  '7f09192946',
  '4649494931',
  '01017f0101',
  '3f4040403f',
  '1f2040201f',
  '3f4038403f',
  '6314081463',
  '0708700807',
  '6151494543',
  '007f414100',
  '0204081020',
  '00417f0000',
  '0402010204',
  '4040404040',
  '0001020400',
  '2054545478',
  '7f48444438',
  '3844444420',
  '384444487f',
  '3854545418',
  '087e090102',
  '0c5252523e',
  '7f08040478',
  '00447d4000',
  '2040443d00',
  '7f10284400',
  '00417f4000',
  '7c04180478',
  '7c08040478',
  '3844444438',
  '7c14141408',
  '081414187c',
  '7c08040408',
  '4854545420',
  '043f444020',
  '3c4040207c',
  '1c2040201c',
  '3c4030403c',
  '4428102844',
  '0c5050503c',
  '4464544c44',
  '0008364100',
  '0000770000',
  '0041360800',
  '1008081008',
]

const SENSE_HAT_TEMPLATE = String.raw`
"""sense_hat for Cirku: the Sense HAT's LED matrix, joystick and sensors over I2C bus 1 (smbus2)."""
import math
import cirku
from collections import namedtuple
from smbus2 import SMBus

__version__ = '1.4 (Cirku)'

ACTION_PRESSED = 'pressed'
ACTION_RELEASED = 'released'
ACTION_HELD = 'held'
DIRECTION_UP = 'up'
DIRECTION_DOWN = 'down'
DIRECTION_LEFT = 'left'
DIRECTION_RIGHT = 'right'
DIRECTION_MIDDLE = 'middle'

InputEvent = namedtuple('InputEvent', ('timestamp', 'direction', 'action'))

_MATRIX, _HTS, _LPS, _AG, _MAG = 0x46, 0x5f, 0x5c, 0x6a, 0x1c
_STICK_REG = 0xf2
_STICK_BITS = ((0x01, DIRECTION_DOWN), (0x02, DIRECTION_RIGHT), (0x04, DIRECTION_UP),
               (0x08, DIRECTION_MIDDLE), (0x10, DIRECTION_LEFT))
_FONT_HEX = CIRKU_FONT_HEX


def _glyph(ch):
    code = ord(ch)
    if code < 32 or code > 126:
        code = ord('?')
    h = _FONT_HEX[code - 32]
    return [int(h[i:i + 2], 16) for i in range(0, 10, 2)]


def _s16(lo, hi):
    v = lo | (hi << 8)
    return v - 65536 if v & 0x8000 else v


class SenseStick:
    """The joystick: events are found by polling the HAT's key register (whenever the script waits or asks)."""

    def __init__(self, bus):
        self._bus = bus
        self._state = 0
        self._events = []
        self._callbacks = {}
        self.direction_up = self.direction_down = self.direction_left = None
        self.direction_right = self.direction_middle = self.direction_any = None
        cirku.add_poller(self._poll)

    def _poll(self):
        try:
            self._bus.write_byte(_MATRIX, _STICK_REG)
            now = self._bus.read_byte(_MATRIX) & 0x1f
        except OSError:
            return
        changed = now ^ self._state
        if not changed:
            return
        stamp = cirku.time_s()
        for bit, direction in _STICK_BITS:
            if changed & bit:
                action = ACTION_PRESSED if now & bit else ACTION_RELEASED
                event = InputEvent(stamp, direction, action)
                self._events.append(event)
                for fn in (getattr(self, 'direction_' + direction), self.direction_any):
                    if fn is not None:
                        fn(event)
        self._state = now

    def get_events(self):
        self._poll()
        events, self._events = self._events, []
        return events

    def wait_for_event(self, emptybuffer=False):
        if emptybuffer:
            self.get_events()
        while not self._events:
            cirku.sleep(0.01)
            self._poll()
        return self._events.pop(0)


class SenseHat:
    def __init__(self, imu_settings_file='RTIMULib', text_assets='sense_hat_text'):
        self._bus = SMBus(1)
        try:
            self._bus.read_byte_data(_MATRIX, 0xf1)
        except OSError:
            raise OSError('Cannot detect RPi-Sense FB device')
        self._rotation = 0
        self._low_light = False
        self._rgb = [[0, 0, 0] for _ in range(64)]   # as the frame buffer holds them (RGB565 precision)
        self._hts = None
        self._bus.write_byte_data(_HTS, 0x20, 0x87)   # power on, 12.5 Hz
        self._bus.write_byte_data(_LPS, 0x20, 0x90)
        self.stick = SenseStick(self._bus)
        self.clear()

    # ----------------------------------------------------------------- LED matrix

    @property
    def rotation(self):
        return self._rotation

    @rotation.setter
    def rotation(self, r):
        self.set_rotation(r)

    def set_rotation(self, r=0, redraw=True):
        if r not in (0, 90, 180, 270):
            raise ValueError('Rotation must be 0, 90, 180 or 270 degrees')
        self._rotation = r
        if redraw:
            self._flush()

    @property
    def low_light(self):
        return self._low_light

    @low_light.setter
    def low_light(self, value):
        self._low_light = bool(value)
        self._flush()

    def _phys(self, x, y):
        r = self._rotation
        if r == 90:
            return 7 - y, x
        if r == 180:
            return 7 - x, 7 - y
        if r == 270:
            return y, 7 - x
        return x, y

    def _five(self, v):
        v >>= 3
        return v >> 1 if self._low_light else v

    def _write_pixel(self, x, y):
        px, py = self._phys(x, y)
        r, g, b = self._rgb[y * 8 + x]
        base = py * 24 + px
        self._bus.write_i2c_block_data(_MATRIX, base, [self._five(r)])
        self._bus.write_i2c_block_data(_MATRIX, base + 8, [self._five(g)])
        self._bus.write_i2c_block_data(_MATRIX, base + 16, [self._five(b)])

    def _flush(self):
        rows = [[0] * 24 for _ in range(8)]
        for y in range(8):
            for x in range(8):
                px, py = self._phys(x, y)
                r, g, b = self._rgb[y * 8 + x]
                rows[py][px] = self._five(r)
                rows[py][8 + px] = self._five(g)
                rows[py][16 + px] = self._five(b)
        for py in range(8):
            self._bus.write_i2c_block_data(_MATRIX, py * 24, rows[py])

    @staticmethod
    def _colour(args):
        if len(args) == 1:
            args = tuple(args[0])
        if len(args) != 3:
            raise ValueError('Pixel arguments must be given as (r, g, b) or r, g, b')
        r, g, b = args
        if not all(isinstance(c, int) or int(c) == c for c in (r, g, b)) or not all(0 <= c <= 255 for c in (r, g, b)):
            raise ValueError('Pixel elements must be between 0 and 255')
        return [int(r) & 0xf8, int(g) & 0xfc, int(b) & 0xf8]

    def set_pixel(self, x, y, *args):
        if x > 7 or x < 0:
            raise ValueError('X position must be between 0 and 7')
        if y > 7 or y < 0:
            raise ValueError('Y position must be between 0 and 7')
        self._rgb[y * 8 + x] = self._colour(args)
        self._write_pixel(x, y)

    def get_pixel(self, x, y):
        if x > 7 or x < 0:
            raise ValueError('X position must be between 0 and 7')
        if y > 7 or y < 0:
            raise ValueError('Y position must be between 0 and 7')
        return list(self._rgb[y * 8 + x])

    def set_pixels(self, pixel_list):
        if len(pixel_list) != 64:
            raise ValueError('Pixel lists must have 64 elements')
        self._rgb = [self._colour(tuple(p)) for p in pixel_list]
        self._flush()

    def get_pixels(self):
        return [list(p) for p in self._rgb]

    def clear(self, *args):
        colour = (0, 0, 0) if not args else (args if len(args) == 3 else tuple(args[0]))
        self.set_pixels([colour] * 64)

    def flip_h(self, redraw=True):
        rows = [self._rgb[y * 8:(y + 1) * 8][::-1] for y in range(8)]
        self._rgb = [p for row in rows for p in row]
        if redraw:
            self._flush()
        return self.get_pixels()

    def flip_v(self, redraw=True):
        rows = [self._rgb[y * 8:(y + 1) * 8] for y in range(8)][::-1]
        self._rgb = [p for row in rows for p in row]
        if redraw:
            self._flush()
        return self.get_pixels()

    def show_letter(self, s, text_colour=[255, 255, 255], back_colour=[0, 0, 0]):
        if len(s) > 1:
            raise ValueError('Only one character may be passed into this method')
        cols = _glyph(s)
        pixels = []
        for y in range(8):
            for x in range(8):
                gx = x - 2
                on = 0 <= gx < 5 and y < 7 and (cols[gx] >> y) & 1
                pixels.append(text_colour if on else back_colour)
        self.set_pixels(pixels)

    def show_message(self, text_string, scroll_speed=.1, text_colour=[255, 255, 255], back_colour=[0, 0, 0]):
        columns = [0] * 8
        for ch in str(text_string):
            columns += _glyph(ch) + [0]
        columns += [0] * 8
        old_rotation = self._rotation
        for start in range(len(columns) - 7):
            window = columns[start:start + 8]
            pixels = []
            for y in range(8):
                for x in range(8):
                    pixels.append(text_colour if y < 7 and (window[x] >> y) & 1 else back_colour)
            self.set_pixels(pixels)
            cirku.sleep(scroll_speed)
        self._rotation = old_rotation

    def load_image(self, file_path, redraw=True):
        raise ImportError('load_image needs the PIL package, which is not available on the simulated Pi')

    # ----------------------------------------------------------------- environment sensors

    def _read(self, addr, reg, n):
        out = []
        while len(out) < n:
            out.extend(self._bus.read_i2c_block_data(addr, (reg + len(out)) | 0x80, min(32, n - len(out))))
        return out

    def _hts_calibration(self):
        if self._hts is None:
            c = self._read(_HTS, 0x30, 16)
            self._hts = {
                'h0': c[0] / 2.0, 'h1': c[1] / 2.0,
                't0': (c[2] | ((c[5] & 0x03) << 8)) / 8.0, 't1': (c[3] | ((c[5] & 0x0c) << 6)) / 8.0,
                'h0o': _s16(c[6], c[7]), 'h1o': _s16(c[10], c[11]),
                't0o': _s16(c[12], c[13]), 't1o': _s16(c[14], c[15]),
            }
        return self._hts

    def _hts_raw(self):
        d = self._read(_HTS, 0x28, 4)
        return _s16(d[0], d[1]), _s16(d[2], d[3])

    def get_humidity(self):
        c = self._hts_calibration()
        h, _ = self._hts_raw()
        value = (h - c['h0o']) * (c['h1'] - c['h0']) / (c['h1o'] - c['h0o']) + c['h0']
        return max(0.0, min(100.0, value))

    @property
    def humidity(self):
        return self.get_humidity()

    def get_temperature_from_humidity(self):
        c = self._hts_calibration()
        _, t = self._hts_raw()
        return (t - c['t0o']) * (c['t1'] - c['t0']) / (c['t1o'] - c['t0o']) + c['t0']

    def get_temperature_from_pressure(self):
        d = self._read(_LPS, 0x2b, 2)
        return 42.5 + _s16(d[0], d[1]) / 480.0

    def get_temperature(self):
        return self.get_temperature_from_humidity()

    @property
    def temp(self):
        return self.get_temperature()

    @property
    def temperature(self):
        return self.get_temperature()

    def get_pressure(self):
        d = self._read(_LPS, 0x28, 3)
        return (d[0] | (d[1] << 8) | (d[2] << 16)) / 4096.0

    @property
    def pressure(self):
        return self.get_pressure()

    # ----------------------------------------------------------------- IMU

    def set_imu_config(self, compass_enabled, gyro_enabled, accel_enabled):
        self._imu_config = (compass_enabled, gyro_enabled, accel_enabled)

    def _accel_g(self):
        d = self._read(_AG, 0x28, 6)
        return [_s16(d[i], d[i + 1]) * 0.000061 for i in (0, 2, 4)]

    def _mag_gauss(self):
        d = self._read(_MAG, 0x28, 6)
        return [_s16(d[i], d[i + 1]) * 0.00014 for i in (0, 2, 4)]

    def _gyro_rad(self):
        d = self._read(_AG, 0x18, 6)
        return [math.radians(_s16(d[i], d[i + 1]) * 0.00875) for i in (0, 2, 4)]

    @staticmethod
    def _tilt(a):
        ax, ay, az = a
        roll = math.atan2(ay, az)
        pitch = math.atan2(-ax, math.hypot(ay, az))
        return pitch, roll

    def get_orientation_radians(self):
        pitch, roll = self._tilt(self._accel_g())
        mx, my, mz = self._mag_gauss()
        mxh = mx * math.cos(pitch) + my * math.sin(roll) * math.sin(pitch) + mz * math.cos(roll) * math.sin(pitch)
        myh = my * math.cos(roll) - mz * math.sin(roll)
        yaw = math.atan2(-mxh, myh)
        return {'pitch': pitch % (2 * math.pi), 'roll': roll % (2 * math.pi), 'yaw': yaw % (2 * math.pi)}

    def get_orientation_degrees(self):
        return {k: math.degrees(v) for k, v in self.get_orientation_radians().items()}

    def get_orientation(self):
        return self.get_orientation_degrees()

    @property
    def orientation(self):
        return self.get_orientation_degrees()

    @property
    def orientation_radians(self):
        return self.get_orientation_radians()

    def get_compass(self):
        return self.get_orientation_degrees()['yaw']

    @property
    def compass(self):
        return self.get_compass()

    def get_accelerometer(self):
        pitch, roll = self._tilt(self._accel_g())
        return {'pitch': math.degrees(pitch) % 360, 'roll': math.degrees(roll) % 360, 'yaw': 0.0}

    @property
    def accel(self):
        return self.get_accelerometer()

    def get_accelerometer_raw(self):
        x, y, z = self._accel_g()
        return {'x': x, 'y': y, 'z': z}

    @property
    def accel_raw(self):
        return self.get_accelerometer_raw()

    def get_gyroscope(self):
        return {'pitch': 0.0, 'roll': 0.0, 'yaw': 0.0}

    @property
    def gyro(self):
        return self.get_gyroscope()

    def get_gyroscope_raw(self):
        x, y, z = self._gyro_rad()
        return {'x': x, 'y': y, 'z': z}

    @property
    def gyro_raw(self):
        return self.get_gyroscope_raw()

    def get_compass_raw(self):
        x, y, z = (v * 100.0 for v in self._mag_gauss())   # microtesla
        return {'x': x, 'y': y, 'z': z}

    @property
    def compass_raw(self):
        return self.get_compass_raw()
`

export const SENSE_HAT_PY = SENSE_HAT_TEMPLATE.replace('CIRKU_FONT_HEX', JSON.stringify(FONT_5X7))

/** CircuitPython `board` and `busio` over the I2C bus 1 shim. */
export const BOARD_PY = String.raw`
"""board for Cirku: the Pi's pins (CircuitPython names)."""
SCL = 'SCL'
SDA = 'SDA'
SCL1 = 'SCL'
SDA1 = 'SDA'


class _Pin:
    def __init__(self, name, bcm):
        self.id = bcm
        self.name = name

    def __repr__(self):
        return 'board.' + self.name


for _n in range(2, 28):
    globals()['D%d' % _n] = _Pin('D%d' % _n, _n)


def I2C():
    import busio
    return busio.I2C(SCL, SDA)
`

export const BUSIO_PY = String.raw`
"""busio for Cirku: I2C on bus 1 (GPIO2 SDA, GPIO3 SCL) of the simulated Pi."""
import smbus2


class I2C:
    def __init__(self, scl=None, sda=None, frequency=100000):
        self.frequency = frequency
        self._locked = False

    def deinit(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.deinit()

    def try_lock(self):
        if self._locked:
            return False
        self._locked = True
        return True

    def unlock(self):
        self._locked = False

    def scan(self):
        found = []
        for addr in range(0x08, 0x78):
            try:
                smbus2._xfer(addr)
                found.append(addr)
            except OSError:
                pass
        return found

    def writeto(self, address, buffer, *, start=0, end=None, stop=True):
        end = len(buffer) if end is None else end
        smbus2._xfer(address, bytes(buffer[start:end]))

    def readfrom_into(self, address, buffer, *, start=0, end=None, stop=True):
        end = len(buffer) if end is None else end
        data = smbus2._xfer(address, (), end - start)
        for i, b in enumerate(data):
            buffer[start + i] = b

    def writeto_then_readfrom(self, address, buffer_out, buffer_in, *, out_start=0, out_end=None,
                              in_start=0, in_end=None, stop=False):
        out_end = len(buffer_out) if out_end is None else out_end
        in_end = len(buffer_in) if in_end is None else in_end
        smbus2._xfer(address, bytes(buffer_out[out_start:out_end]))
        data = smbus2._xfer(address, (), in_end - in_start)
        for i, b in enumerate(data):
            buffer_in[in_start + i] = b
`

export const ADAFRUIT_PCA9685_PY = String.raw`
"""adafruit_pca9685 for Cirku: the PCA9685 16-channel PWM controller over busio.I2C."""
import time

__version__ = '3.4 (Cirku)'


class PWMChannel:
    def __init__(self, pca, index):
        self._pca = pca
        self._index = index

    @property
    def frequency(self):
        return self._pca.frequency

    @property
    def duty_cycle(self):
        reg = 0x06 + 4 * self._index
        d = self._pca._read(reg, 4)
        on = d[0] | ((d[1] & 0x0f) << 8)
        off = d[2] | ((d[3] & 0x0f) << 8)
        if d[1] & 0x10:
            return 0xFFFF
        return min(0xFFFF, ((off - on) & 0xfff) * 16)

    @duty_cycle.setter
    def duty_cycle(self, value):
        if not 0 <= value <= 0xFFFF:
            raise ValueError('Out of range')
        if value == 0xFFFF:
            on, off = 0x1000, 0
        else:
            on, off = 0, (value + 1) // 16
        reg = 0x06 + 4 * self._index
        self._pca._write(reg, [on & 0xff, on >> 8, off & 0xff, off >> 8])


class PCAChannels:
    def __init__(self, pca):
        self._pca = pca
        self._channels = [None] * 16

    def __len__(self):
        return 16

    def __getitem__(self, index):
        if not self._channels[index]:
            self._channels[index] = PWMChannel(self._pca, index)
        return self._channels[index]


class PCA9685:
    def __init__(self, i2c_bus, *, address=0x40, reference_clock_speed=25000000):
        self.i2c_bus = i2c_bus
        self.address = address
        self.channels = PCAChannels(self)
        self.reference_clock_speed = reference_clock_speed
        self.reset()

    def _write(self, reg, data):
        self.i2c_bus.writeto(self.address, bytes([reg] + list(data)))

    def _read(self, reg, n):
        out = bytearray(n)
        self.i2c_bus.writeto_then_readfrom(self.address, bytes([reg]), out)
        return list(out)

    def reset(self):
        self._write(0x00, [0x00])   # MODE1: awake, auto-increment off (the chip does it anyway)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.deinit()

    def deinit(self):
        self.reset()

    @property
    def frequency(self):
        prescale = self._read(0xfe, 1)[0]
        return self.reference_clock_speed / 4096 / (prescale + 1)

    @frequency.setter
    def frequency(self, freq):
        prescale = int(self.reference_clock_speed / 4096.0 / freq + 0.5) - 1
        if prescale < 3:
            raise ValueError('PCA9685 cannot output at the given frequency')
        old = self._read(0x00, 1)[0]
        self._write(0x00, [(old & 0x7f) | 0x10])   # sleep
        self._write(0xfe, [prescale])
        self._write(0x00, [old])
        time.sleep(0.005)
        self._write(0x00, [old | 0xa1])            # restart, auto-increment
`

export const ADAFRUIT_MOTOR_PY = String.raw`
"""adafruit_motor.motor for Cirku: brushed DC motors on two PWM outputs."""

FAST_DECAY = 0
SLOW_DECAY = 1


class DCMotor:
    def __init__(self, positive_pwm, negative_pwm):
        self._positive = positive_pwm
        self._negative = negative_pwm
        self._throttle = None
        self._decay_mode = FAST_DECAY

    @property
    def throttle(self):
        return self._throttle

    @throttle.setter
    def throttle(self, value):
        if value is not None and not -1.0 <= value <= 1.0:
            raise ValueError('Throttle must be None or between -1.0 and +1.0')
        self._throttle = value
        if value is None:            # free-spin
            self._positive.duty_cycle = 0
            self._negative.duty_cycle = 0
        elif value == 0:             # brake
            self._positive.duty_cycle = 0xFFFF
            self._negative.duty_cycle = 0xFFFF
        else:
            duty = int(0xFFFF * abs(value))
            if self._decay_mode == FAST_DECAY:
                if value > 0:
                    self._positive.duty_cycle = 0xFFFF
                    self._negative.duty_cycle = 0xFFFF - duty
                else:
                    self._positive.duty_cycle = 0xFFFF - duty
                    self._negative.duty_cycle = 0xFFFF
            else:
                if value > 0:
                    self._positive.duty_cycle = duty
                    self._negative.duty_cycle = 0
                else:
                    self._positive.duty_cycle = 0
                    self._negative.duty_cycle = duty

    @property
    def decay_mode(self):
        return self._decay_mode

    @decay_mode.setter
    def decay_mode(self, mode):
        if mode not in (FAST_DECAY, SLOW_DECAY):
            raise ValueError('Decay mode must be FAST_DECAY or SLOW_DECAY')
        self._decay_mode = mode
`

export const ADAFRUIT_STEPPER_PY = String.raw`
"""adafruit_motor.stepper for Cirku: a bipolar stepper on four PWM outputs."""
import math

FORWARD = 1
BACKWARD = 2
SINGLE = 1
DOUBLE = 2
INTERLEAVE = 3
MICROSTEP = 4


class StepperMotor:
    def __init__(self, coil1, coil2, coil3, coil4, microsteps=16):
        self._coil = (coil1, coil3, coil2, coil4)
        self._current_microstep = 0
        self._microsteps = microsteps
        self._curve = [int(round(0xFFFF * math.sin(math.pi / (2 * microsteps) * i))) for i in range(microsteps + 1)]
        self._update_coils()

    def _update_coils(self, *, microstepping=False):
        duty = [0, 0, 0, 0]
        trailing = (self._current_microstep // self._microsteps) % 4
        leading = (trailing + 1) % 4
        microstep = self._current_microstep % self._microsteps
        duty[leading] = self._curve[microstep]
        duty[trailing] = self._curve[self._microsteps - microstep]
        if not microstepping and duty[leading] == duty[trailing] and duty[leading] > 0:
            duty[leading] = 0xFFFF
            duty[trailing] = 0xFFFF
        for i in range(4):
            self._coil[i].duty_cycle = duty[i]

    def release(self):
        for coil in self._coil:
            coil.duty_cycle = 0

    def onestep(self, *, direction=FORWARD, style=SINGLE):
        step_size = 0
        if style == MICROSTEP:
            step_size = 1
        else:
            half = self._microsteps // 2
            full = self._microsteps
            extra = self._current_microstep % half
            if extra != 0:
                if direction == FORWARD:
                    self._current_microstep += half - extra
                else:
                    self._current_microstep -= extra
                step_size = 0
            elif style == INTERLEAVE:
                step_size = half
            current_interleave = self._current_microstep // half
            if (style == SINGLE and current_interleave % 2 == 1) or (style == DOUBLE and current_interleave % 2 == 0):
                step_size = half
            elif style in (SINGLE, DOUBLE):
                step_size = full
        if direction == FORWARD:
            self._current_microstep += step_size
        else:
            self._current_microstep -= step_size
        self._update_coils(microstepping=style == MICROSTEP)
        return self._current_microstep
`

export const ADAFRUIT_MOTORKIT_PY = String.raw`
"""adafruit_motorkit for Cirku: the DC and stepper motor HAT (PCA9685 at 0x60 + TB6612)."""
from adafruit_pca9685 import PCA9685
from adafruit_motor import motor, stepper

__version__ = '1.6 (Cirku)'


class MotorKit:
    def __init__(self, address=0x60, i2c=None, pwm_frequency=1600):
        if i2c is None:
            import board
            i2c = board.I2C()
        self._pca = PCA9685(i2c, address=address)
        self._pca.frequency = pwm_frequency
        self._motors = [None] * 4
        self._steppers = [None] * 2

    def _dc(self, index, pwm, positive, negative):
        if self._motors[index] is None:
            self._pca.channels[pwm].duty_cycle = 0xFFFF
            self._motors[index] = motor.DCMotor(self._pca.channels[positive], self._pca.channels[negative])
        return self._motors[index]

    @property
    def motor1(self):
        return self._dc(0, 8, 9, 10)  # PWM 8, terminal A input 9, terminal B input 10

    @property
    def motor2(self):
        return self._dc(1, 13, 11, 12)

    @property
    def motor3(self):
        return self._dc(2, 2, 3, 4)

    @property
    def motor4(self):
        return self._dc(3, 7, 5, 6)

    @property
    def stepper1(self):
        if self._steppers[0] is None:
            self._pca.channels[8].duty_cycle = 0xFFFF
            self._pca.channels[13].duty_cycle = 0xFFFF
            ch = self._pca.channels
            self._steppers[0] = stepper.StepperMotor(ch[10], ch[9], ch[11], ch[12])
        return self._steppers[0]

    @property
    def stepper2(self):
        if self._steppers[1] is None:
            self._pca.channels[2].duty_cycle = 0xFFFF
            self._pca.channels[7].duty_cycle = 0xFFFF
            ch = self._pca.channels
            self._steppers[1] = stepper.StepperMotor(ch[4], ch[3], ch[5], ch[6])
        return self._steppers[1]
`
