import type { ProjectTemplate } from '@/types/templates'
import { STAND_UP, TemplateBuilder } from './builder'
import { PI_CAMERA_MOTION } from './firmwarePhase9'

/** Pi 4 + Pi Camera on the CSI ribbon (the camera stands on its edge, lens into the room): OpenCV motion detection. */
export const piCameraMotionTemplate: ProjectTemplate = {
  meta: {
    id: 'pi-camera-motion',
    name: 'Pi camera motion detector',
    description: 'A Pi 4 with a Pi Camera spots the person walking by with OpenCV.',
    boards: ['Raspberry Pi 4', 'Pi Camera'],
    pictureParts: ['pi4b', 'picam_v2'],
  },
  build(options) {
    const b = new TemplateBuilder('Pi camera motion detector', options)
    b.part('pi-1', 'pi4b', 'Pi 4', -0.1, 0.05)
      // The ribbon is not rigid: the camera keeps its own place and aim (lens along +Z).
      .tilted('cam-1', 'picam_v2', 'Pi Camera', [0.12, 0.013, 0.05], STAND_UP, undefined, {
        hostId: 'pi-1',
        header: 'pi_csi',
        ribbon: true,
      })
      .firmware('pi-1', 'python', PI_CAMERA_MOTION)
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
