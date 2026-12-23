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
    // Half a turn, so the ribbon reaches the camera connector over the free side of the Pi and not
    // through its USB ports. The model's ribbon is straight: the camera stands where its end meets
    // the connector, with the lens along +Z.
    b.part('pi-1', 'pi4b', 'Pi 4', -0.08, 0.05, {}, Math.PI)
      .tilted('cam-1', 'picam_v2', 'Pi Camera', [0.0775, 0.0135, 0.0308], STAND_UP, undefined, {
        hostId: 'pi-1',
        header: 'pi_csi',
        ribbon: true,
      })
      .firmware('pi-1', 'python', PI_CAMERA_MOTION)
      .view([0, 0, 0.05], [0.02, 0.17, 0.22])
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
