import { z } from 'zod'
import { CommandError, defineHostCommand, type ProjectHost } from '../command'
import type { PinTone } from '../host'

const boardId = z.string().min(1).describe('Placed part id of the board')
const toneSchema = z.enum(['high', 'low', 'pwm', 'analog', 'conflict', 'floating'])
const simStatus = z.object({
  status: z.enum(['idle', 'compiling', 'running', 'paused']),
  speed: z.number(),
  simTimeSeconds: z.number(),
  error: z.string().nullable(),
})
const diagnostic = z.object({
  severity: z.enum(['error', 'warning']),
  file: z.string().optional(),
  line: z.number().int().optional(),
  message: z.string(),
})
const compileReport = z.object({
  boardId: z.string(),
  ok: z.boolean(),
  sizeBytes: z.number().nullable(),
  diagnostics: z.array(diagnostic),
  summary: z.string(),
})
const pinReading = z.object({ label: z.string(), tone: toneSchema })
const readOnlyBase = { mutates: false, readOnly: true, costly: false } as const
const actionBase = { mutates: false, readOnly: false } as const

// --- Inspect -------------------------------------------------------------------------------

export const listParts = defineHostCommand({
  name: 'list_parts',
  description:
    "Search the part library (built-in and the user's custom parts). Returns part ids you can pass to add_part / add_device. Filter by category or a name search.",
  group: 'inspect',
  ...readOnlyBase,
  input: z.object({ category: z.string().optional(), search: z.string().optional() }),
  output: z.object({
    parts: z.array(
      z.object({ id: z.string(), name: z.string(), category: z.string(), fidelity: z.string() }),
    ),
  }),
  execute: (host, input) => ({ parts: host.listParts(input) }),
})

export const getPartDatasheet = defineHostCommand({
  name: 'get_part_datasheet',
  description:
    'Pins (ids, labels, types, voltage) and default properties of a library part; ICs also carry info (package pinout by pin number, truth table, notes). Read it before wiring so you use real pin ids.',
  group: 'inspect',
  ...readOnlyBase,
  input: z.object({ partId: z.string().min(1) }),
  output: z.object({
    id: z.string(),
    name: z.string(),
    category: z.string(),
    fidelity: z.string(),
    description: z.string().optional(),
    info: z
      .object({
        function: z.string(),
        package: z.string().optional(),
        pinout: z
          .array(z.object({ pin: z.number(), id: z.string(), label: z.string() }))
          .optional(),
        truthTable: z
          .object({
            headers: z.array(z.string()),
            rows: z.array(z.array(z.union([z.string(), z.number()]))),
          })
          .optional(),
        notes: z.array(z.string()).optional(),
      })
      .optional(),
    properties: z.record(z.string(), z.unknown()),
    controls: z
      .array(
        z.object({
          id: z.string(),
          kind: z.string(),
          label: z.string(),
          min: z.number().optional(),
          max: z.number().optional(),
          step: z.number().optional(),
          objects: z.array(z.string()).optional(),
        }),
      )
      .optional()
      .describe('Controls of a user-built part; work them with trigger_event kind "set_control".'),
    pins: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        type: z.string(),
        voltage: z.number().optional(),
        direction: z.string().optional(),
      }),
    ),
  }),
  execute(host, { partId }) {
    const sheet = host.getPartDatasheet(partId)
    if (!sheet) throw new CommandError(`No library part "${partId}". Use list_parts.`)
    return sheet
  },
})

export const checkCircuit = defineHostCommand({
  name: 'check_circuit',
  description:
    'Electrical rule check of the current circuit: shorts, 5 V into 3.3 V pins, LED without resistor, pin over-current. Errors would block Run.',
  group: 'inspect',
  ...readOnlyBase,
  input: z.object({}),
  output: z.object({
    problems: z.array(
      z.object({
        severity: z.enum(['error', 'warning']),
        message: z.string(),
        partIds: z.array(z.string()),
      }),
    ),
  }),
  execute: (host) => ({ problems: host.checkCircuit() }),
})

// --- Code ----------------------------------------------------------------------------------

export const compile = defineHostCommand({
  name: 'compile',
  description:
    'Compile the firmware of a board with the local toolchain (arduino-cli / Zig). Slow (seconds to a minute); the first ESP32 compile may need a download the user must confirm. Returns errors with file and line.',
  group: 'code',
  ...actionBase,
  costly: true,
  input: z.object({ boardId }),
  output: compileReport,
  execute: (host, { boardId }) => host.compile(boardId),
})

export const getCompileErrors = defineHostCommand({
  name: 'get_compile_errors',
  description: 'Diagnostics of the last compile of a board, without compiling again.',
  group: 'code',
  ...readOnlyBase,
  input: z.object({ boardId }),
  output: z.object({ report: compileReport.nullable() }),
  execute: (host, { boardId }) => ({ report: host.lastCompileReport(boardId) }),
})

// --- Run -----------------------------------------------------------------------------------

export const start = defineHostCommand({
  name: 'start',
  description:
    'Start (or resume) the simulation. Compiles boards that need it first, and refuses to run when the circuit has blocking errors (see check_circuit). While it runs, parts, wires and code are locked.',
  group: 'run',
  ...actionBase,
  costly: true,
  input: z.object({}),
  output: simStatus,
  execute: (host) => host.start(),
})

export const pause = defineHostCommand({
  name: 'pause',
  description: 'Pause the running simulation.',
  group: 'run',
  ...actionBase,
  costly: false,
  input: z.object({}),
  output: simStatus,
  execute: (host) => host.pause(),
})

export const step = defineHostCommand({
  name: 'step',
  description:
    'Advance a paused (or not yet started) simulation by one small step, then stay paused.',
  group: 'run',
  ...actionBase,
  costly: false,
  input: z.object({}),
  output: simStatus,
  execute: (host) => host.step(),
})

export const stop = defineHostCommand({
  name: 'stop',
  description: 'Stop the simulation and unlock editing. Live readings are cleared.',
  group: 'run',
  ...actionBase,
  costly: false,
  input: z.object({}),
  output: simStatus,
  execute: (host) => host.stop(),
})

export const setSpeed = defineHostCommand({
  name: 'set_speed',
  description: 'Set simulation speed: 0.25, 0.5, 1, 2 or 4 times real time.',
  group: 'run',
  ...actionBase,
  costly: false,
  input: z.object({
    speed: z.union([z.literal(0.25), z.literal(0.5), z.literal(1), z.literal(2), z.literal(4)]),
  }),
  output: simStatus,
  execute: (host, { speed }) => host.setSpeed(speed),
})

export const getStatus = defineHostCommand({
  name: 'get_status',
  description:
    'Simulation status: idle, compiling, running or paused, speed, simulated time, last error.',
  group: 'run',
  ...readOnlyBase,
  input: z.object({}),
  output: simStatus,
  execute: (host) => host.status(),
})

// --- Observe -------------------------------------------------------------------------------

export const readSerial = defineHostCommand({
  name: 'read_serial',
  description:
    'Lines a board printed on Serial. Pass afterId (the last id you saw) to read only new lines.',
  group: 'observe',
  ...readOnlyBase,
  input: z.object({
    boardId,
    afterId: z.number().int().optional(),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  output: z.object({
    lines: z.array(z.object({ id: z.number().int(), timeSeconds: z.number(), text: z.string() })),
  }),
  execute: (host, { boardId, afterId, limit }) => ({
    lines: host.readSerial(boardId, { afterId, limit }),
  }),
})

export const readRealSerial = defineHostCommand({
  name: 'read_real_serial',
  description:
    "Lines a REAL board (plugged in by USB) printed on Serial. Read-only, and only while the user has that port open in the Serial Monitor (Source = Real); otherwise open is false: ask the user to open it. You can't open ports or upload.",
  group: 'observe',
  ...readOnlyBase,
  input: z.object({
    afterId: z.number().int().optional(),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  output: z.object({
    open: z.boolean(),
    port: z.string().nullable(),
    baud: z.number().int().nullable(),
    lines: z.array(z.object({ id: z.number().int(), timeSeconds: z.number(), text: z.string() })),
  }),
  execute: (host, { afterId, limit }) => host.readRealSerial({ afterId, limit }),
})

export const readTerminal = defineHostCommand({
  name: 'read_terminal',
  description: 'Recent output lines of a Raspberry Pi (or other Linux board) terminal.',
  group: 'observe',
  ...readOnlyBase,
  input: z.object({
    partId: z.string().min(1),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  output: z.object({ lines: z.array(z.string()) }),
  execute: (host, { partId, limit }) => ({ lines: host.readTerminal(partId, { limit }) }),
})

export const readPins = defineHostCommand({
  name: 'read_pins',
  description:
    'Live pin states while the simulation is on: per part, per pin id, a label (e.g. "5 V") and a tone: high, low, pwm, analog, conflict or floating. Leave partId out for all parts.',
  group: 'observe',
  ...readOnlyBase,
  input: z.object({ partId: z.string().min(1).optional() }),
  output: z.object({ pins: z.record(z.string(), z.record(z.string(), pinReading)) }),
  execute: (host, { partId }) => ({ pins: host.readPins(partId) }),
})

export const getMqttMessages = defineHostCommand({
  name: 'get_mqtt_messages',
  description:
    'Latest MQTT messages seen by the simulated broker, newest last. Optionally one topic.',
  group: 'observe',
  ...readOnlyBase,
  input: z.object({
    topic: z.string().optional(),
    limit: z.number().int().min(1).max(500).default(50),
  }),
  output: z.object({
    messages: z.array(
      z.object({ topic: z.string(), payload: z.string(), timeSeconds: z.number() }),
    ),
  }),
  execute: (host, { topic, limit }) => ({ messages: host.mqttMessages({ topic, limit }) }),
})

export const getSensorValues = defineHostCommand({
  name: 'get_sensor_values',
  description:
    'What each sensor in the scene currently reads (temperature, light, distance...), and while running the litres, cloudiness, salt or soil moisture of every tank and pot (`water`) and the flow in each hose in L/min, and of every fire and burnable thing how strongly it burns (`fire`) with the smoke in ppm.',
  group: 'observe',
  ...readOnlyBase,
  input: z.object({}),
  output: z.object({
    sensors: z.array(
      z.object({ partId: z.string(), name: z.string(), values: z.record(z.string(), z.number()) }),
    ),
    water: z
      .object({
        items: z.record(z.string(), z.record(z.string(), z.number())),
        hoses: z.record(z.string(), z.number()),
      })
      .optional(),
    fire: z
      .object({
        items: z.record(z.string(), z.record(z.string(), z.number())),
        smoke: z.record(z.string(), z.number()),
      })
      .optional(),
  }),
  execute(host) {
    const water = host.waterValues?.()
    const fire = host.fireValues?.()
    return {
      sensors: host.sensorValues(),
      ...(water ? { water } : {}),
      ...(fire ? { fire } : {}),
    }
  },
})

export const screenshotView = defineHostCommand({
  name: 'screenshot_view',
  description: 'A PNG image of the 3D viewport as the user sees it (base64).',
  group: 'observe',
  ...readOnlyBase,
  costly: true,
  input: z.object({}),
  output: z.object({ mimeType: z.string(), base64: z.string() }),
  execute: (host) => host.screenshot(),
})

// --- World ---------------------------------------------------------------------------------

export const triggerEvent = defineHostCommand({
  name: 'trigger_event',
  description:
    "Poke the running simulation like a user would: press or release a button, turn a potentiometer or the little screw on a module (ratio 0..1), work a control of a user-built part (set_control), switch a router on or off, do something to a tank, pot or tap (water), light a fire, put it out or make more smoke (fire), cut a board's Wi-Fi link, or type into a board's Serial. Only while running or paused.",
  group: 'world',
  ...actionBase,
  costly: false,
  input: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('press_button'), partId: z.string().min(1), pressed: z.boolean() }),
    z.object({
      kind: z.literal('set_potentiometer'),
      partId: z.string().min(1),
      ratio: z.number().min(0).max(1),
      screw: z
        .string()
        .optional()
        .describe(
          'Onboard potentiometer of a module (sensitivity, delay, vout, contrast); default its first one.',
        ),
    }),
    z.object({
      kind: z.literal('set_control'),
      partId: z.string().min(1),
      control: z.string().min(1).describe('Control id of a user-built part.'),
      value: z
        .union([z.boolean(), z.number(), z.string(), z.null()])
        .describe(
          'button/switch: true or false. slider/number: a number. text: text. tap: the object name, or null to take it away.',
        ),
      holdMs: z
        .number()
        .int()
        .min(1)
        .max(60_000)
        .optional()
        .describe('button and tap only: let go by itself after this much simulated time.'),
    }),
    z.object({
      kind: z.literal('router_power'),
      routerId: z.string().min(1),
      enabled: z.boolean(),
    }),
    z.object({
      kind: z.literal('water'),
      itemId: z.string().min(1).describe('Id of a tank, pot or tap.'),
      action: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('add'), litres: z.number().positive().max(1000) }),
        z.object({ kind: z.literal('empty') }),
        z.object({ kind: z.literal('dirt'), ntu: z.number().min(0).max(3000) }),
        z.object({ kind: z.literal('salt'), ppt: z.number().min(0).max(40) }),
        z.object({ kind: z.literal('leak'), leak: z.enum(['off', 'drip', 'hole']) }),
        z.object({ kind: z.literal('tap'), open: z.boolean() }),
      ]),
    }),
    z.object({
      kind: z.literal('fire'),
      itemId: z
        .string()
        .min(1)
        .describe('Id of a candle, fire, smoke source, burnable box or burnable model.'),
      action: z.enum(['light', 'put_out', 'more_smoke']),
    }),
    z.object({ kind: z.literal('cut_wifi_link'), boardId, cut: z.boolean() }),
    z.object({ kind: z.literal('send_serial'), boardId, text: z.string().max(1000) }),
  ]),
  output: z.object({ ok: z.literal(true) }),
  async execute(host, event) {
    if (host.status().status === 'idle') {
      throw new CommandError('The simulation is not running. Use start first.')
    }
    await host.triggerEvent(event)
    return { ok: true as const }
  },
})

// --- Test ----------------------------------------------------------------------------------

export const assertionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('serial_contains'),
    boardId,
    text: z.string().min(1),
    regex: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('pin_tone'),
    partId: z.string().min(1),
    pinId: z.string().min(1),
    tone: toneSchema,
  }),
  z.object({
    kind: z.literal('mqtt_message'),
    topic: z.string().min(1),
    payloadContains: z.string().optional(),
  }),
  z.object({
    kind: z.literal('sensor_between'),
    partId: z.string().min(1),
    key: z.string().min(1),
    min: z.number().optional(),
    max: z.number().optional(),
  }),
  z.object({ kind: z.literal('sim_time_at_least'), seconds: z.number().min(0) }),
])
export type Assertion = z.infer<typeof assertionSchema>

export const assertionResultSchema = z.object({
  passed: z.boolean(),
  assertion: assertionSchema,
  detail: z.string(),
})
export type AssertionResult = z.infer<typeof assertionResultSchema>

export function evaluateAssertion(host: ProjectHost, a: Assertion): AssertionResult {
  const result = (passed: boolean, detail: string): AssertionResult => ({
    passed,
    assertion: a,
    detail,
  })
  switch (a.kind) {
    case 'serial_contains': {
      const lines = host.readSerial(a.boardId, { limit: 500 })
      let test: (s: string) => boolean
      try {
        const re = a.regex ? new RegExp(a.text) : null
        test = re ? (s) => re.test(s) : (s) => s.includes(a.text)
      } catch {
        return result(false, `"${a.text}" is not a valid regular expression.`)
      }
      const hit = lines.find((l) => test(l.text))
      return hit
        ? result(true, `Found "${hit.text}" at ${hit.timeSeconds.toFixed(2)} s.`)
        : result(
            false,
            `No serial line from ${a.boardId} matches "${a.text}" (${lines.length} lines read).`,
          )
    }
    case 'pin_tone': {
      const tone: PinTone | undefined = host.readPins(a.partId)[a.partId]?.[a.pinId]?.tone
      if (!tone) return result(false, `No live reading for ${a.partId}.${a.pinId}.`)
      return result(tone === a.tone, `${a.partId}.${a.pinId} is ${tone}, expected ${a.tone}.`)
    }
    case 'mqtt_message': {
      const msgs = host.mqttMessages({ topic: a.topic, limit: 500 })
      const hit = msgs.find(
        (m) => a.payloadContains === undefined || m.payload.includes(a.payloadContains),
      )
      return hit
        ? result(true, `Topic ${a.topic} carried "${hit.payload}".`)
        : result(false, `No matching message on ${a.topic} (${msgs.length} seen).`)
    }
    case 'sensor_between': {
      const value = host.sensorValues().find((s) => s.partId === a.partId)?.values[a.key]
      if (value === undefined) return result(false, `No value "${a.key}" for ${a.partId}.`)
      const ok = (a.min === undefined || value >= a.min) && (a.max === undefined || value <= a.max)
      return result(
        ok,
        `${a.partId}.${a.key} = ${value} (range ${a.min ?? '-∞'}..${a.max ?? '∞'}).`,
      )
    }
    case 'sim_time_at_least': {
      const t = host.status().simTimeSeconds
      return result(t >= a.seconds, `Simulated time is ${t.toFixed(2)} s, needs ${a.seconds} s.`)
    }
  }
}

export const assertCommand = defineHostCommand({
  name: 'assert',
  description:
    'Check one thing about the running simulation (serial text, pin state, MQTT message, sensor range, elapsed sim time). Returns passed and why. Does not stop the run.',
  group: 'test',
  ...readOnlyBase,
  input: assertionSchema,
  output: assertionResultSchema,
  execute: (host, a) => evaluateAssertion(host, a),
})

export const testReportSchema = z.object({
  name: z.string(),
  passed: z.boolean(),
  total: z.number().int(),
  failed: z.number().int(),
  results: z.array(assertionResultSchema),
  simTimeSeconds: z.number(),
  /** False when a camera uses a webcam or a video / image file: the run is not repeatable. */
  deterministic: z.boolean(),
  nondeterministicSources: z.array(z.string()),
})
export type TestReport = z.infer<typeof testReportSchema>

export const runTestSuite = defineHostCommand({
  name: 'run_test_suite',
  description:
    'Evaluate a list of assertions against the current simulation state and keep the report (get_test_report). Typical use: start, wait until the sketch has run for a while, then run the suite. Does not stop the run. The report says `deterministic: false` (and lists `nondeterministicSources`) when a camera uses a webcam or a video / image file: such a run does not repeat.',
  group: 'test',
  ...readOnlyBase,
  input: z.object({
    name: z.string().min(1).max(100).default('suite'),
    assertions: z.array(assertionSchema).min(1).max(100),
  }),
  output: testReportSchema,
  execute(host, { name, assertions }, ctx) {
    const results = assertions.map((a) => evaluateAssertion(host, a))
    const failed = results.filter((r) => !r.passed).length
    const live = (host.cameraSources?.() ?? []).filter((c) => !c.deterministic)
    const report: TestReport = {
      name,
      passed: failed === 0,
      total: results.length,
      failed,
      results,
      simTimeSeconds: host.status().simTimeSeconds,
      deterministic: live.length === 0,
      nondeterministicSources: live.map((c) => `${c.name} (${c.partId}): ${c.source}`),
    }
    ctx.state.lastTestReport = report
    return report
  },
})

export const getTestReport = defineHostCommand({
  name: 'get_test_report',
  description: 'The report of the last run_test_suite, or null when none ran in this session.',
  group: 'test',
  ...readOnlyBase,
  input: z.object({}),
  output: z.object({ report: testReportSchema.nullable() }),
  execute: (_host, _input, ctx) => ({
    report: (ctx.state.lastTestReport as TestReport | null) ?? null,
  }),
})
