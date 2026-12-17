import { RPI_GPIO_PY, GPIOZERO_PY } from './gpio'
import { SERIAL_PY, SMBUS2_PY, SMBUS_PY, SPIDEV_PY } from './buses'
import { CIRKU_BOOT_PY, CIRKU_INIT_PY, CIRKU_RUNNER_PY } from './cirkuCore'
import {
  CIRKU_SOCKET_PY,
  PAHO_CLIENT_PY,
  PAHO_PUBLISH_PY,
  PAHO_SUBSCRIBE_PY,
  REQUESTS_PY,
} from './net'

export { CIRKU_BOOT_PY }

/** Where the Cirku Python modules live in the Pi's file system (first on `sys.path`). */
export const CIRKU_PY_LIB = '/home/pi/.cirku/lib'

/** Cirku's Python modules, by path below `CIRKU_PY_LIB`. */
export const CIRKU_PYTHON_MODULES: Readonly<Record<string, string>> = {
  'cirku/__init__.py': CIRKU_INIT_PY,
  'cirku/_runner.py': CIRKU_RUNNER_PY,
  'cirku_socket.py': CIRKU_SOCKET_PY,
  'RPi/__init__.py': '',
  'RPi/GPIO.py': RPI_GPIO_PY,
  'gpiozero/__init__.py': GPIOZERO_PY,
  'smbus2/__init__.py': SMBUS2_PY,
  'smbus.py': SMBUS_PY,
  'spidev.py': SPIDEV_PY,
  'serial/__init__.py': SERIAL_PY,
  'paho/__init__.py': '',
  'paho/mqtt/__init__.py': "__version__ = '2.1.0 (Cirku)'\n",
  'paho/mqtt/client.py': PAHO_CLIENT_PY,
  'paho/mqtt/publish.py': PAHO_PUBLISH_PY,
  'paho/mqtt/subscribe.py': PAHO_SUBSCRIBE_PY,
  'requests/__init__.py': REQUESTS_PY,
}
