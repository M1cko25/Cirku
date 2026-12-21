/**
 * `picamera2` and `libcamera` stand-ins for the Pi camera (9.4, ADR-096). The API follows the real
 * library: `Picamera2()`, `create_preview_configuration` / `create_still_configuration` /
 * `create_video_configuration`, `configure`, `start`, `capture_array`, `capture_file`,
 * `capture_metadata`, `stop`, `close`. Pictures come from the camera part mounted on the Pi's CSI
 * ribbon through the `picam_*` system calls (3D scene, webcam, file, or the headless test pattern),
 * one frame period of the sensor mode apart in simulated time.
 *
 * Arrays have libcamera's memory layout: `RGB888` is B,G,R per pixel (what OpenCV expects),
 * `BGR888` is R,G,B, `XRGB8888` is B,G,R,255 and `XBGR8888` is R,G,B,255. Needs `numpy`, which the
 * Pi runtime loads (and `opencv-python` for `cv2`) on first use.
 */
export const PICAMERA2_PY = String.raw`
import base64 as _b64
import struct as _struct
import zlib as _zlib
import numpy as _np
from cirku import call as _call, now_ns as _now_ns

_FORMATS = {
    'RGB888': (3, (2, 1, 0)),
    'BGR888': (3, (0, 1, 2)),
    'XRGB8888': (4, (2, 1, 0, -1)),
    'XBGR8888': (4, (0, 1, 2, -1)),
    'YUV420': (1, ()),
}


class Preview:
    NULL = 0
    DRM = 1
    QT = 2
    QTGL = 3


class _Controls(dict):
    pass


class Picamera2:
    Preview = Preview

    def __init__(self, camera_num=0, verbose_console=None, tuning=None):
        info = _call('picam_info')
        if not info.get('ok'):
            raise RuntimeError(
                'Camera __init__ sequence did not complete. '
                '(no camera is mounted on the Pi camera connector)'
            )
        self._modes = info['modes']
        self._max_pixels = info['maxPixels']
        self.camera_num = camera_num
        self.started = False
        self.is_open = True
        self.camera_config = None
        self._controls = {}
        self._frame = 0
        full = max(self._modes, key=lambda m: m['width'] * m['height'])
        self._full = (full['width'], full['height'])
        default = self._modes[len(self._modes) // 2 if len(self._modes) > 2 else 0]
        self._default_size = (default['width'], default['height'])
        self.camera_properties = {
            'Model': info.get('sensor', 'imx219'),
            'PixelArraySize': self._full,
            'Rotation': 0,
            'Location': 2,
        }
        self.sensor_modes = [
            {
                'size': (m['width'], m['height']),
                'fps': float(m['fps']),
                'bit_depth': 10,
                'format': 'SBGGR10_CSI2P',
                'crop_limits': (0, 0, m['width'], m['height']),
            }
            for m in self._modes
        ]
        self.camera_controls = {
            'ExposureTime': (60, 66666, 20000),
            'AnalogueGain': (1.0, 16.0, 1.0),
            'Brightness': (-1.0, 1.0, 0.0),
            'Contrast': (0.0, 32.0, 1.0),
        }

    @staticmethod
    def global_camera_info():
        info = _call('picam_info')
        if not info.get('ok'):
            return []
        return [{'Model': 'imx219', 'Location': 2, 'Rotation': 0, 'Id': '/base/soc/i2c0mux/i2c@1/imx219@10', 'Num': 0}]

    # --- configurations -----------------------------------------------------------------------

    def _make_config(self, use_case, fmt, size, main, lores, raw, transform, controls, buffer_count):
        main = dict(main or {})
        main.setdefault('format', fmt)
        main.setdefault('size', size)
        main['size'] = tuple(int(v) for v in main['size'])
        return {
            'use_case': use_case,
            'transform': transform,
            'colour_space': None,
            'buffer_count': buffer_count,
            'queue': True,
            'display': 'main' if use_case == 'preview' else None,
            'encode': 'main' if use_case == 'video' else None,
            'sensor': {},
            'main': main,
            'lores': lores,
            'raw': raw,
            'controls': dict(controls or {}),
        }

    def create_preview_configuration(self, main=None, lores=None, raw=None, transform=None,
                                     colour_space=None, buffer_count=4, controls=None,
                                     display='main', encode='main', queue=True, sensor=None):
        return self._make_config('preview', 'XBGR8888', (640, 480), main, lores, raw, transform, controls, buffer_count)

    def create_still_configuration(self, main=None, lores=None, raw=None, transform=None,
                                   colour_space=None, buffer_count=1, controls=None,
                                   display=None, encode=None, queue=True, sensor=None):
        # The real default is the sensor's full size; the simulator hands out the sensor's middle mode.
        return self._make_config('still', 'BGR888', self._default_size, main, lores, raw, transform, controls, buffer_count)

    def create_video_configuration(self, main=None, lores=None, raw=None, transform=None,
                                   colour_space=None, buffer_count=6, controls=None,
                                   display=None, encode='main', queue=True, sensor=None):
        return self._make_config('video', 'YUV420', (1280, 720), main, lores, raw, transform, controls, buffer_count)

    def configure(self, camera_config='preview'):
        if isinstance(camera_config, str):
            camera_config = getattr(self, 'create_%s_configuration' % camera_config)()
        main = camera_config['main']
        w, h = main['size']
        fmt = main.get('format', 'XBGR8888')
        if fmt not in _FORMATS:
            raise RuntimeError('Invalid format %r for the main stream' % (fmt,))
        if w < 16 or h < 16 or w * h > self._max_pixels:
            raise ValueError(
                'main stream size %dx%d is not supported by the simulator (16x16 to 4 megapixels)' % (w, h)
            )
        if self.started:
            raise RuntimeError('Camera must be stopped before configuring')
        self.camera_config = camera_config
        self._controls.update(camera_config.get('controls') or {})

    def switch_mode(self, camera_config):
        self.stop()
        self.configure(camera_config)
        self.start()

    def set_controls(self, controls):
        self._controls.update(controls)

    def start_preview(self, preview=None, **kwargs):
        return None

    def stop_preview(self):
        return None

    # --- running ------------------------------------------------------------------------------

    def start(self, config=None, show_preview=False):
        if config is not None:
            self.configure(config)
        if self.camera_config is None:
            self.configure('preview')
        self.started = True

    def stop(self):
        self.started = False

    def close(self):
        self.started = False
        self.is_open = False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _grab(self, name, jpeg=False, quality=90):
        if not self.started:
            raise RuntimeError('Camera is not started: call start() before capturing')
        if name != 'main':
            raise RuntimeError('Only the "main" stream is available in the simulator')
        main = self.camera_config['main']
        w, h = main['size']
        fmt = main.get('format', 'XBGR8888')
        r = _call('picam_capture', width=w, height=h, format=fmt, jpeg=jpeg, quality=quality)
        if r.get('error'):
            raise RuntimeError('Camera frontend has timed out: ' + str(r['error']))
        self._frame = r['index']
        self._timestamp = r['timeNs']
        return r, (w, h), fmt

    def capture_array(self, name='main', wait=True):
        r, (w, h), fmt = self._grab(name)
        data = _np.frombuffer(_b64.b64decode(r['b64']), dtype=_np.uint8).copy()
        channels = _FORMATS[fmt][0]
        if fmt == 'YUV420':
            return data.reshape((h * 3 // 2, w))
        return data.reshape((h, w, channels))

    def capture_metadata(self, wait=True):
        return {
            'SensorTimestamp': int(getattr(self, '_timestamp', _now_ns())),
            'FrameDuration': 33333,
            'ExposureTime': int(self._controls.get('ExposureTime', 20000)),
            'AnalogueGain': float(self._controls.get('AnalogueGain', 1.0)),
            'DigitalGain': 1.0,
            'Lux': 300.0,
            'ColourTemperature': 4500,
        }

    def capture_request(self, wait=True):
        return _Request(self)

    def capture_image(self, name='main', wait=True):
        from PIL import Image
        return Image.fromarray(self._rgb(self.capture_array(name)))

    def _rgb(self, arr):
        fmt = self.camera_config['main'].get('format', 'XBGR8888')
        if fmt == 'YUV420':
            raise RuntimeError('YUV420 frames cannot be saved as pictures')
        order = _FORMATS[fmt][1]
        # arr is in memory order; pick R,G,B
        pos = {src: i for i, src in enumerate(order)}
        return arr[:, :, [pos[0], pos[1], pos[2]]]

    def capture_file(self, file_output, name='main', format=None, wait=True, signal_function=None):
        path = file_output if isinstance(file_output, str) else None
        if format is None and path is not None:
            ext = path.rsplit('.', 1)[-1].lower() if '.' in path else ''
            format = {'jpg': 'jpeg', 'jpeg': 'jpeg', 'png': 'png', 'bmp': 'bmp', 'ppm': 'ppm'}.get(ext)
        if format is None:
            raise RuntimeError('Cannot determine the file format: pass format= or use a known extension')
        format = format.lower()
        if format in ('jpg', 'jpeg'):
            r, _, _ = self._grab(name, jpeg=True, quality=90)
            data = _b64.b64decode(r['b64'])
        else:
            arr = self.capture_array(name)
            data = _encode_image(self._rgb(arr), format)
        if path is not None:
            with open(path, 'wb') as f:
                f.write(data)
        else:
            file_output.write(data)
        return self.capture_metadata()

    def start_and_capture_file(self, name='image.jpg', delay=1, show_preview=False, initial_delay=1, preview_mode='preview', capture_mode='still', num_files=1, **kw):
        import time
        self.configure(self.create_preview_configuration() if self.camera_config is None else self.camera_config)
        self.start()
        time.sleep(initial_delay)
        for i in range(num_files):
            self.capture_file(name % i if '%' in name else name)
            if i + 1 < num_files:
                time.sleep(delay)
        self.stop()


class _Request:
    def __init__(self, cam):
        self._cam = cam
        self._arr = cam.capture_array()

    def make_array(self, name='main'):
        return self._arr

    def make_buffer(self, name='main'):
        return self._arr.tobytes()

    def get_metadata(self):
        return self._cam.capture_metadata()

    def release(self):
        pass


def _png(rgb):
    h, w = rgb.shape[:2]
    raw = _np.concatenate([_np.zeros((h, 1), _np.uint8), rgb.reshape(h, w * 3)], axis=1).tobytes()

    def chunk(tag, body):
        return _struct.pack('>I', len(body)) + tag + body + _struct.pack('>I', _zlib.crc32(tag + body) & 0xFFFFFFFF)

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', _struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', _zlib.compress(raw, 6)) + chunk(b'IEND', b''))


def _bmp(rgb):
    h, w = rgb.shape[:2]
    row = (w * 3 + 3) & ~3
    pad = row - w * 3
    bgr = rgb[::-1, :, ::-1]
    body = b''.join(bgr[y].tobytes() + b'\0' * pad for y in range(h))
    head = b'BM' + _struct.pack('<IHHI', 54 + len(body), 0, 0, 54)
    dib = _struct.pack('<IiiHHIIiiII', 40, w, h, 1, 24, 0, len(body), 2835, 2835, 0, 0)
    return head + dib + body


def _encode_image(rgb, fmt):
    if fmt == 'png':
        return _png(rgb)
    if fmt == 'bmp':
        return _bmp(rgb)
    if fmt == 'ppm':
        h, w = rgb.shape[:2]
        return b'P6\n%d %d\n255\n' % (w, h) + rgb.tobytes()
    raise RuntimeError('Unsupported picture format %r' % (fmt,))
`

export const LIBCAMERA_PY = String.raw`
class Transform:
    def __init__(self, hflip=False, vflip=False, transpose=False, rotation=0):
        self.hflip = bool(hflip)
        self.vflip = bool(vflip)
        self.transpose = bool(transpose)
        self.rotation = rotation

    def __repr__(self):
        return 'Transform(hflip=%s, vflip=%s)' % (self.hflip, self.vflip)


class ColorSpace:
    @staticmethod
    def Sycc():
        return 'sYCC'

    @staticmethod
    def Srgb():
        return 'sRGB'

    @staticmethod
    def Rec709():
        return 'Rec709'


class controls:
    pass
`
