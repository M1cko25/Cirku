import type { LessonStep, TourStep } from '@/types/onboarding'

/** The five tips of the first-run tour (Phase 7 UI v1, section F). */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'parts',
    target: 'parts',
    side: 'right',
    title: 'Parts',
    body: 'Boards, sensors and outputs live here. Click a part, then click the 3D view to place it.',
  },
  {
    id: 'viewport',
    target: 'viewport',
    side: 'top',
    title: 'The 3D room',
    body: 'Your system lives here. Drag to orbit, scroll to zoom, and Home resets the view.',
  },
  {
    id: 'wire',
    target: 'wire',
    side: 'bottom',
    title: 'Wiring',
    body: 'Pick the Wire tool (W), then click one pin and another to connect them.',
  },
  {
    id: 'code',
    target: 'code',
    side: 'top',
    title: 'Code and Compile',
    body: 'Select a board to edit its sketch here. Compile builds it, offline, on your PC.',
  },
  {
    id: 'run',
    target: 'run',
    side: 'bottom',
    title: 'Run',
    body: 'Run starts the simulation: boards execute the real firmware and the dashboard goes live.',
  },
]

export const LESSON_TITLE = 'Build a smart room in 15 minutes'

/** The side-panel lesson: a lamp that comes on when someone walks into a dark room. */
export const LESSON_STEPS: readonly LessonStep[] = [
  {
    id: 'new',
    title: 'Start a blank project',
    detail: 'File menu → New project → Blank project.',
  },
  {
    id: 'board',
    title: 'Place an ESP32 and a Wi-Fi router',
    detail:
      'Parts → Boards → ESP32 DevKit. The router is in Network. Set its name to Home, password secret.',
  },
  {
    id: 'parts',
    title: 'Add a motion sensor, a light sensor and a relay',
    detail: 'Parts → Sensors: PIR HC-SR501 and LDR module. Parts → Actuators: 1-channel relay.',
  },
  {
    id: 'wires',
    title: 'Wire them up',
    detail:
      'PIR OUT → D27, light module AO → D34, relay IN → D26. The motion sensor and the relay run on 5 V (VIN), the light module on 3V3. All three share GND.',
  },
  {
    id: 'code',
    title: 'Write the sketch',
    detail:
      'Select the ESP32 and open the code tab. Read the pins, publish them over MQTT, switch the relay. The Smart room template has a finished sketch to compare with.',
  },
  {
    id: 'compile',
    title: 'Compile',
    detail: 'Press Compile. The first ESP32 build asks to download the compiler once.',
  },
  {
    id: 'run',
    title: 'Run and watch the Serial tab',
    detail: 'Press Run. You should see "mqtt connected". Dim the room in World → Environment.',
  },
  {
    id: 'person',
    title: 'Send someone in',
    detail:
      'World → Moving objects: add a person who walks past the sensor. The relay clicks and the lamp turns on.',
  },
  {
    id: 'dashboard',
    title: 'Build the dashboard',
    detail: 'Dashboard view: add a gauge for room/light and a switch for room/lamp.',
  },
]
