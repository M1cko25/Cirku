/** `RPi.GPIO` and `gpiozero` on Cirku's simulated 40-pin header (ADR-047). */

export const RPI_GPIO_PY = String.raw`
"""RPi.GPIO for Cirku: same API, pins are the simulated header (BCM GPIO0-27)."""
import cirku

VERSION = '0.7.1 (Cirku)'
RPI_INFO = {'P1_REVISION': 3, 'REVISION': 'c03111', 'TYPE': 'Pi 4 Model B', 'MANUFACTURER': 'Cirku',
            'PROCESSOR': 'BCM2711', 'RAM': '4G'}
RPI_REVISION = 3

BOARD = 10
BCM = 11
OUT = 0
IN = 1
HIGH = 1
LOW = 0
PUD_OFF = 20
PUD_DOWN = 21
PUD_UP = 22
RISING = 31
FALLING = 32
BOTH = 33
UNKNOWN = -1
HARD_PWM = 43
SERIAL = 40
SPI = 41
I2C = 42

_BOARD_TO_BCM = {3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24,
                 19: 10, 21: 9, 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12,
                 33: 13, 35: 19, 36: 16, 37: 26, 38: 20, 40: 21}
_EDGES = {RISING: 'rising', FALLING: 'falling', BOTH: 'both'}

_mode = None
_dirs = {}
_callbacks = {}


def setmode(mode):
    global _mode
    if mode not in (BOARD, BCM):
        raise ValueError('An invalid mode was passed to setmode()')
    if _mode is not None and _mode != mode:
        raise ValueError('A different mode has already been set!')
    _mode = mode


def getmode():
    return _mode


def setwarnings(flag):
    pass


def _channels(channel):
    return list(channel) if isinstance(channel, (list, tuple)) else [channel]


def _pin(channel):
    if _mode is None:
        raise RuntimeError('Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)')
    bcm = _BOARD_TO_BCM.get(channel) if _mode == BOARD else channel
    if not isinstance(bcm, int) or not 0 <= bcm <= 27:
        raise ValueError('The channel sent is invalid on a Raspberry Pi')
    return 'GPIO%d' % bcm


def setup(channel, direction, pull_up_down=PUD_OFF, initial=None):
    for ch in _channels(channel):
        pin = _pin(ch)
        if direction == OUT:
            cirku.call('gpio_mode', pin=pin, mode='output')
            if initial is not None:
                cirku.call('gpio_write', pin=pin, value=1 if initial else 0)
        elif direction == IN:
            pull = {PUD_UP: 'up', PUD_DOWN: 'down'}.get(pull_up_down, 'none')
            cirku.call('gpio_mode', pin=pin, mode='input', pull=pull)
        else:
            raise ValueError('An invalid direction was passed to setup()')
        _dirs[pin] = direction


def output(channel, value):
    channels = _channels(channel)
    values = list(value) if isinstance(value, (list, tuple)) else [value] * len(channels)
    if len(values) != len(channels):
        raise RuntimeError('Number of channels != number of values')
    for ch, v in zip(channels, values):
        pin = _pin(ch)
        if _dirs.get(pin) != OUT:
            raise RuntimeError('The GPIO channel has not been set up as an OUTPUT')
        cirku.call('gpio_write', pin=pin, value=1 if v else 0)


def input(channel):
    pin = _pin(channel)
    if pin not in _dirs:
        raise RuntimeError('You must setup() the GPIO channel first')
    return cirku.call('gpio_read', pin=pin)['value']


def gpio_function(channel):
    return _dirs.get(_pin(channel), IN)


def add_event_detect(channel, edge, callback=None, bouncetime=None):
    pin = _pin(channel)
    if _dirs.get(pin) != IN:
        raise RuntimeError('You must setup() the GPIO channel as an input first')
    if pin in _callbacks:
        raise RuntimeError('Conflicting edge detection already enabled for this GPIO channel')
    if edge not in _EDGES:
        raise ValueError('The edge must be set to RISING, FALLING or BOTH')
    _callbacks[pin] = (_EDGES[edge], bouncetime, channel)
    cirku.watch(pin, _EDGES[edge], callback, bouncetime, channel)


def add_event_callback(channel, callback):
    pin = _pin(channel)
    if pin not in _callbacks:
        raise RuntimeError('Add event detection using add_event_detect first before adding a callback')
    edge, bouncetime, ch = _callbacks[pin]
    cirku.watch(pin, edge, callback, bouncetime, ch)


def remove_event_detect(channel):
    pin = _pin(channel)
    _callbacks.pop(pin, None)
    cirku.unwatch(pin)


def event_detected(channel):
    cirku.check_edges()
    return cirku.detected(_pin(channel))


def wait_for_edge(channel, edge, bouncetime=None, timeout=None):
    pin = _pin(channel)
    if edge not in _EDGES:
        raise ValueError('The edge must be set to RISING, FALLING or BOTH')
    hit = []
    cirku.watch(pin, _EDGES[edge], lambda ch: hit.append(ch), bouncetime, channel)
    try:
        ok = cirku.wait_for(lambda: bool(hit), None if timeout is None else timeout / 1000.0)
    finally:
        cirku.unwatch(pin)
        if pin in _callbacks:
            e, b, ch = _callbacks[pin]
            cirku.watch(pin, e, None, b, ch)
    return channel if ok else None


def cleanup(channel=None):
    pins = list(_dirs) if channel is None else [_pin(c) for c in _channels(channel)]
    for pin in pins:
        cirku.unwatch(pin)
        _callbacks.pop(pin, None)
        cirku.call('gpio_mode', pin=pin, mode='input')
        _dirs.pop(pin, None)


class PWM:
    """PWM on an output: the simulator gets the frequency and the duty cycle, not every edge."""

    def __init__(self, channel, frequency):
        self._pin = _pin(channel)
        if _dirs.get(self._pin) != OUT:
            raise RuntimeError('You must setup() the GPIO channel as an output first')
        self._check_frequency(frequency)
        self.frequency = float(frequency)
        self.duty = 0.0
        self.running = False

    @staticmethod
    def _check_frequency(frequency):
        if frequency <= 0.0:
            raise ValueError('frequency must be greater than 0.0')

    @staticmethod
    def _check_duty(dutycycle):
        if not 0.0 <= dutycycle <= 100.0:
            raise ValueError('dutycycle must have a value from 0.0 to 100.0')

    def _apply(self):
        if self.running:
            cirku.call('gpio_pwm', pin=self._pin, hz=self.frequency, duty=self.duty / 100.0)

    def start(self, dutycycle):
        self._check_duty(dutycycle)
        self.duty = float(dutycycle)
        self.running = True
        self._apply()

    def ChangeDutyCycle(self, dutycycle):
        self._check_duty(dutycycle)
        self.duty = float(dutycycle)
        self._apply()

    def ChangeFrequency(self, frequency):
        self._check_frequency(frequency)
        self.frequency = float(frequency)
        self._apply()

    def stop(self):
        if self.running:
            self.running = False
            cirku.call('gpio_write', pin=self._pin, value=0)
`

export const GPIOZERO_TONES_PY = String.raw`
"""gpiozero.tones for Cirku: a note as a frequency in Hz."""
import math
import re


class Tone(float):
    """Tone('A4'), Tone(69) (MIDI, below 128) and Tone(440.0) are the same note."""

    _SEMITONES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
    _NAMES = ('C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B')
    _NOTE = re.compile(r'([A-G])([#b\u266f\u266d]?)([0-9])')

    def __new__(cls, value=None, *, frequency=None, note=None, midi=None):
        if [value, frequency, note, midi].count(None) != 3:
            raise TypeError('expected precisely one argument')
        if isinstance(value, Tone):
            return value
        if isinstance(value, str):
            note = value
        elif value is not None:
            if 0 <= value < 128:
                midi = value
            else:
                frequency = value
        if note is not None:
            return cls.from_note(note)
        if midi is not None:
            return cls.from_midi(midi)
        return cls.from_frequency(frequency)

    @classmethod
    def from_frequency(cls, freq):
        if not 0 < freq <= 20000:
            raise ValueError('invalid frequency: %r' % (freq,))
        return super().__new__(cls, freq)

    @classmethod
    def from_midi(cls, midi_note):
        midi = int(midi_note)
        if not 0 <= midi < 128:
            raise ValueError('invalid MIDI note: %r' % (midi_note,))
        return cls.from_frequency(440.0 * 2 ** ((midi - 69) / 12))

    @classmethod
    def from_note(cls, note):
        m = cls._NOTE.fullmatch(note) if isinstance(note, str) else None
        if m is None:
            raise ValueError('invalid note specification: %r' % (note,))
        shift = {'': 0, '#': 1, '\u266f': 1}.get(m.group(2), -1)
        return cls.from_midi(12 * (int(m.group(3)) + 1) + cls._SEMITONES[m.group(1)] + shift)

    @property
    def frequency(self):
        return float(self)

    @property
    def midi(self):
        midi = int(round(12 * math.log2(float(self) / 440.0) + 69))
        if 0 <= midi < 128:
            return midi
        raise ValueError('%f is outside the MIDI note range' % float(self))

    @property
    def note(self):
        octave = self.midi // 12 - 1
        if octave < 0:
            raise ValueError('%f is outside the notation range' % float(self))
        return '%s%d' % (self._NAMES[self.midi % 12], octave)

    def up(self, semitones=1):
        return Tone.from_midi(self.midi + semitones)

    def down(self, semitones=1):
        return Tone.from_midi(self.midi - semitones)

    def __repr__(self):
        try:
            return '<Tone note=%r midi=%r frequency=%.2fHz>' % (self.note, self.midi, float(self))
        except ValueError:
            return '<Tone frequency=%.2fHz>' % float(self)
`

export const GPIOZERO_PY = String.raw`
"""gpiozero for Cirku: the common devices on the simulated header (BCM numbering)."""
import inspect
import math
import cirku
from .tones import Tone

__version__ = '2.0.1 (Cirku)'


class GPIOZeroError(Exception):
    pass


class BadPinFactory(GPIOZeroError):
    pass


class PinInvalidPin(GPIOZeroError):
    pass


class GPIOPinInUse(GPIOZeroError):
    pass


class OutputDeviceBadValue(GPIOZeroError, ValueError):
    pass


_in_use = set()


def _pin_name(pin):
    if isinstance(pin, str):
        s = pin.upper()
        if s.startswith('BOARD'):
            from RPi.GPIO import _BOARD_TO_BCM
            num = _BOARD_TO_BCM.get(int(s[5:]))
        elif s.startswith('GPIO'):
            num = int(s[4:])
        elif s.startswith('BCM'):
            num = int(s[3:])
        else:
            num = int(s)
    else:
        num = pin
    if not isinstance(num, int) or not 0 <= num <= 27:
        raise PinInvalidPin('%r is not a valid pin' % (pin,))
    return 'GPIO%d' % num


def _call(fn, device):
    if fn is None:
        return
    try:
        params = [p for p in inspect.signature(fn).parameters.values()
                  if p.default is inspect.Parameter.empty and p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)]
    except (TypeError, ValueError):
        params = []
    if params:
        fn(device)
    else:
        fn()


class Device:
    pin_factory = None

    def __init__(self, pin=None, pin_factory=None):
        self._closed = False
        if pin is None:
            raise GPIOZeroError('No pin given')
        self._pin_name = _pin_name(pin)
        if self._pin_name in _in_use:
            raise GPIOPinInUse('pin %s is already in use by another gpiozero object' % self._pin_name)
        _in_use.add(self._pin_name)
        self.pin = int(self._pin_name[4:])

    def close(self):
        if not self._closed:
            self._closed = True
            _in_use.discard(self._pin_name)
            cirku.unwatch(self._pin_name)
            cirku.call('gpio_mode', pin=self._pin_name, mode='input')

    @property
    def closed(self):
        return self._closed

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def __repr__(self):
        return '<gpiozero.%s object on pin GPIO%d>' % (type(self).__name__, self.pin)


class OutputDevice(Device):
    def __init__(self, pin=None, active_high=True, initial_value=False, pin_factory=None):
        super().__init__(pin, pin_factory)
        self.active_high = active_high
        self._value = False
        self._task = None
        cirku.call('gpio_mode', pin=self._pin_name, mode='output')
        self._write(bool(initial_value))

    def _write(self, value):
        self._value = bool(value)
        level = self._value if self.active_high else not self._value
        cirku.call('gpio_write', pin=self._pin_name, value=1 if level else 0)

    def _stop_task(self):
        if self._task is not None:
            cirku.cancel_task(self._task)
            self._task = None

    def on(self):
        self._stop_task()
        self._write(True)

    def off(self):
        self._stop_task()
        self._write(False)

    def toggle(self):
        self._stop_task()
        self._write(not self._value)

    @property
    def value(self):
        return int(self._value)

    @value.setter
    def value(self, v):
        self._stop_task()
        self._write(bool(v))

    @property
    def is_active(self):
        return self._value

    def close(self):
        self._stop_task()
        super().close()


class DigitalOutputDevice(OutputDevice):
    def blink(self, on_time=1, off_time=1, n=None, background=True):
        self._stop_task()

        def run():
            i = 0
            while n is None or i < n:
                self._write(True)
                yield on_time
                self._write(False)
                yield off_time
                i += 1
            self._task = None

        if background:
            self._task = cirku.add_task(run())
        else:
            for delay in run():
                cirku.sleep(delay)


class LED(DigitalOutputDevice):
    @property
    def is_lit(self):
        return self._value


class Buzzer(DigitalOutputDevice):
    def beep(self, on_time=1, off_time=1, n=None, background=True):
        self.blink(on_time, off_time, n, background)


class PWMOutputDevice(DigitalOutputDevice):
    def __init__(self, pin=None, active_high=True, initial_value=0, frequency=100, pin_factory=None):
        self._check_value(initial_value)
        self._frequency = frequency
        super().__init__(pin, active_high, False, pin_factory)
        if initial_value:
            self._write(initial_value)

    @staticmethod
    def _check_value(value):
        if not 0 <= value <= 1:
            raise OutputDeviceBadValue('PWM value must be between 0 and 1')

    def _write(self, value):
        self._value = float(value)
        duty = self._value if self.active_high else 1.0 - self._value
        cirku.call('gpio_pwm', pin=self._pin_name, hz=self._frequency, duty=duty)

    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, v):
        self._check_value(v)
        self._stop_task()
        self._write(v)

    @property
    def is_active(self):
        return self._value > 0

    @property
    def frequency(self):
        return self._frequency

    @frequency.setter
    def frequency(self, hz):
        if hz is None or hz <= 0:
            raise GPIOZeroError('frequency must be greater than 0')
        self._frequency = hz
        self._write(self._value)

    def toggle(self):
        self._stop_task()
        self._write(1.0 - self._value)

    def blink(self, on_time=1, off_time=1, fade_in_time=0, fade_out_time=0, n=None, background=True):
        self._stop_task()

        def run():
            fps = 25
            i = 0
            while n is None or i < n:
                steps = int(fps * fade_in_time)
                for k in range(steps):
                    self._write(k / steps)
                    yield 1 / fps
                self._write(1)
                yield on_time
                steps = int(fps * fade_out_time)
                for k in range(steps):
                    self._write(1 - k / steps)
                    yield 1 / fps
                self._write(0)
                yield off_time
                i += 1
            self._task = None

        if background:
            self._task = cirku.add_task(run())
        else:
            for delay in run():
                cirku.sleep(delay)

    def pulse(self, fade_in_time=1, fade_out_time=1, n=None, background=True):
        self.blink(0, 0, fade_in_time, fade_out_time, n, background)


class PWMLED(PWMOutputDevice):
    @property
    def is_lit(self):
        return self.is_active


class TonalBuzzer(Device):
    """A passive buzzer that plays notes (gpiozero.tones.Tone) around mid_tone."""

    def __init__(self, pin=None, initial_value=None, mid_tone=Tone('A4'), octaves=1, pin_factory=None):
        if octaves <= 0 or octaves != int(octaves):
            raise ValueError('octaves must be an integer greater than 0')
        mid = Tone(mid_tone)
        self._mid_tone = mid
        self._octaves = int(octaves)
        self._tone = None
        super().__init__(pin, pin_factory)
        cirku.call('gpio_mode', pin=self._pin_name, mode='output')
        self.value = initial_value

    def play(self, tone):
        if tone is None:
            self._tone = None
            cirku.call('gpio_write', pin=self._pin_name, value=0)
            return
        tone = Tone(tone)
        # Compared a little loosely: the ends of the range are rounded frequencies.
        if not self.min_tone * 0.9999 <= tone <= self.max_tone * 1.0001:
            raise ValueError("tone is out of the device's range")
        self._tone = tone
        cirku.call('gpio_pwm', pin=self._pin_name, hz=float(tone), duty=0.5)

    def stop(self):
        self.play(None)

    @property
    def tone(self):
        return self._tone

    @tone.setter
    def tone(self, value):
        self.play(value)

    @property
    def value(self):
        if self._tone is None:
            return None
        return math.log2(self._tone / self._mid_tone) / self._octaves

    @value.setter
    def value(self, v):
        if v is None:
            self.stop()
        elif -1 <= v <= 1:
            self.play(Tone.from_frequency(self._mid_tone * 2 ** (self._octaves * v)))
        else:
            raise OutputDeviceBadValue('TonalBuzzer value must be between -1 and 1, or None')

    @property
    def is_active(self):
        return self._tone is not None

    @property
    def octaves(self):
        return self._octaves

    @property
    def min_tone(self):
        return Tone.from_frequency(self._mid_tone / 2 ** self._octaves)

    @property
    def mid_tone(self):
        return self._mid_tone

    @property
    def max_tone(self):
        return Tone.from_frequency(self._mid_tone * 2 ** self._octaves)


class InputDevice(Device):
    def __init__(self, pin=None, pull_up=False, active_state=None, pin_factory=None):
        super().__init__(pin, pin_factory)
        if pull_up is None:
            if active_state is None:
                raise GPIOZeroError('active_state must be set when pull_up is None')
            pull = 'none'
            self._active_high = bool(active_state)
        else:
            pull = 'up' if pull_up else 'down'
            self._active_high = not pull_up
        self.pull_up = pull_up
        cirku.call('gpio_mode', pin=self._pin_name, mode='input', pull=pull)

    def _read(self):
        level = cirku.call('gpio_read', pin=self._pin_name)['value']
        return bool(level) == self._active_high

    @property
    def value(self):
        return int(self._read())

    @property
    def is_active(self):
        return self._read()


class DigitalInputDevice(InputDevice):
    def __init__(self, pin=None, pull_up=False, active_state=None, bounce_time=None, pin_factory=None):
        super().__init__(pin, pull_up, active_state, pin_factory)
        self.bounce_time = bounce_time
        self._when_activated = None
        self._when_deactivated = None
        self._watching = False

    def _ensure_watch(self):
        if self._watching:
            return
        self._watching = True
        bounce_ms = None if self.bounce_time is None else self.bounce_time * 1000

        def on_edge(_channel):
            active = self._read()
            _call(self._when_activated if active else self._when_deactivated, self)

        cirku.watch(self._pin_name, 'both', on_edge, bounce_ms)

    @property
    def when_activated(self):
        return self._when_activated

    @when_activated.setter
    def when_activated(self, fn):
        self._when_activated = fn
        self._ensure_watch()

    @property
    def when_deactivated(self):
        return self._when_deactivated

    @when_deactivated.setter
    def when_deactivated(self, fn):
        self._when_deactivated = fn
        self._ensure_watch()

    def wait_for_active(self, timeout=None):
        self._ensure_watch()
        return cirku.wait_for(self._read, timeout)

    def wait_for_inactive(self, timeout=None):
        self._ensure_watch()
        return cirku.wait_for(lambda: not self._read(), timeout)


class Button(DigitalInputDevice):
    def __init__(self, pin=None, pull_up=True, active_state=None, bounce_time=None,
                 hold_time=1, hold_repeat=False, pin_factory=None):
        super().__init__(pin, pull_up, active_state, bounce_time, pin_factory)
        self.hold_time = hold_time
        self.hold_repeat = hold_repeat

    is_pressed = DigitalInputDevice.is_active
    when_pressed = DigitalInputDevice.when_activated
    when_released = DigitalInputDevice.when_deactivated
    wait_for_press = DigitalInputDevice.wait_for_active
    wait_for_release = DigitalInputDevice.wait_for_inactive


class MotionSensor(DigitalInputDevice):
    def __init__(self, pin=None, pull_up=False, active_state=None, queue_len=1, sample_rate=10,
                 threshold=0.5, partial=False, pin_factory=None):
        super().__init__(pin, pull_up, active_state, None, pin_factory)

    motion_detected = DigitalInputDevice.is_active
    when_motion = DigitalInputDevice.when_activated
    when_no_motion = DigitalInputDevice.when_deactivated
    wait_for_motion = DigitalInputDevice.wait_for_active
    wait_for_no_motion = DigitalInputDevice.wait_for_inactive


class LineSensor(DigitalInputDevice):
    line_detected = DigitalInputDevice.is_active
    when_line = DigitalInputDevice.when_activated
    when_no_line = DigitalInputDevice.when_deactivated


def pause():
    cirku.sleep_forever()
`
