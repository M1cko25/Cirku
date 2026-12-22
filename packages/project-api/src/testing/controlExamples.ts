import { BUILDING_GUIDE } from '../commands/guide'

/** The JSON examples of the building guide's controls section: `[keypad corner, joystick]`. */
export function guideControlExamples(): Record<string, unknown>[] {
  const section = BUILDING_GUIDE.split('## 5b. Controls on a custom part')[1]!.split('\n## ')[0]!
  return [...section.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!))
}

const KEYS = ['123', '456', '789', '*0#']
const KEY_NAMES: Readonly<Record<string, string>> = { '*': 'star', '#': 'hash' }

/** The full 4 × 3 keypad the guide's corner grows into (12 keys, no script). */
export function keypad4x3Example(): Record<string, unknown> {
  const keys = KEYS.flatMap((row, r) =>
    [...row].map((label, c) => ({ label, name: KEY_NAMES[label] ?? label, r, c })),
  )
  const pinIds = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3']
  return {
    name: 'Keypad 4x3',
    category: 'input',
    description: 'Twelve keys. Each key connects its row pin to its column pin while it is held.',
    spec: {
      body: { widthMm: 46, depthMm: 66, color: '#1b1b1f', cornerRadiusMm: 2 },
      features: [
        ...keys.map((k) => ({
          kind: 'button',
          id: `key_${k.name}`,
          xMm: (k.c - 1) * 14,
          yMm: -25 + k.r * 14,
          sizeMm: 9,
        })),
        { kind: 'header', id: 'j1', xMm: 0, yMm: 29, cols: 7, gender: 'male', pinIds },
      ],
    },
    pins: pinIds.map((id) => ({ id, voltage: 5 })),
    controls: keys.map((k) => ({
      kind: 'button',
      id: `k_${k.name}`,
      label: k.label,
      spot: `key_${k.name}`,
      action: { kind: 'connect_pins', pins: [`R${k.r + 1}`, `C${k.c + 1}`] },
    })),
  }
}
