import type { ProjectTemplate, TemplateId, TemplateMeta } from '@/types/templates'
import { esp32BasePumpTemplate } from './esp32BasePump'
import { esp32CamStreamTemplate } from './esp32CamStream'
import { ethernetWebServerTemplate } from './ethernetWebServer'
import { fireAlarmTemplate } from './fireAlarm'
import { greenhouseTemplate } from './greenhouse'
import { halfAdderTemplate } from './halfAdder'
import { lcdKeypadMenuTemplate } from './lcdKeypadMenu'
import { motorShieldCarTemplate } from './motorShieldCar'
import { piCameraMotionTemplate } from './piCameraMotion'
import { parkingSensorTemplate } from './parkingSensor'
import { plantMonitorTemplate } from './plantMonitor'
import { senseHatWeatherTemplate } from './senseHatWeather'
import { sensorShieldServoTemplate } from './sensorShieldServo'
import { smartRoomTemplate } from './smartRoom'

export const projectTemplates: readonly ProjectTemplate[] = [
  smartRoomTemplate,
  greenhouseTemplate,
  parkingSensorTemplate,
  plantMonitorTemplate,
  fireAlarmTemplate,
  // Phase 9: expansion boards, cameras and logic chips (9.16)
  sensorShieldServoTemplate,
  lcdKeypadMenuTemplate,
  motorShieldCarTemplate,
  ethernetWebServerTemplate,
  esp32BasePumpTemplate,
  senseHatWeatherTemplate,
  esp32CamStreamTemplate,
  piCameraMotionTemplate,
  halfAdderTemplate,
]

export const templateMetas: readonly TemplateMeta[] = projectTemplates.map((t) => t.meta)

export function getTemplate(id: TemplateId): ProjectTemplate | undefined {
  return projectTemplates.find((t) => t.meta.id === id)
}
