import type { ProjectTemplate } from '@/types/templates'
import { STAND_UP, TemplateBuilder } from './builder'
import { ESP32_CAM_STREAM } from './firmwarePhase9'

/** ESP32-CAM on its USB base, standing up so the lens looks into the room, streaming MJPEG over Wi-Fi. */
export const esp32CamStreamTemplate: ProjectTemplate = {
  meta: {
    id: 'esp32-cam-stream',
    name: 'ESP32-CAM stream',
    description: 'An ESP32-CAM streams the room as MJPEG; open its address in the Camera tab.',
    boards: ['ESP32-CAM', 'ESP32-CAM-MB base'],
    pictureParts: ['esp32_cam', 'base_esp32cam_mb'],
  },
  build(options) {
    const b = new TemplateBuilder('ESP32-CAM stream', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.3, { ssid: 'Home', password: 'secret' })
      // On its edge (quarter turn about X): the board's top, and the lens with it, faces +Z.
      .tilted('base-1', 'base_esp32cam_mb', 'ESP32-CAM base', [0, 0.0145, 0], STAND_UP)
      .mounted('cam-1', 'esp32_cam', 'ESP32-CAM', 'base-1', 'esp32cam_mb', {
        picture_source: 'scene',
      })
      .firmware('cam-1', 'arduino', ESP32_CAM_STREAM)
      .view([0, 0.02, 0], [0.06, 0.09, 0.17])
    b.doc.environment = {
      ...b.doc.environment,
      people: [
        {
          id: 'person-1',
          name: 'Visitor',
          waypoints: [
            [-0.9, 0, 1.5],
            [0.9, 0, 1.5],
          ],
          speedPreset: 'walk',
          speedMps: 0.6,
          loopMode: 'ping-pong',
          paused: false,
          visible: true,
        },
      ],
    }
    return b.doc
  },
}
