import { describe, expect, it } from 'vitest'
import { DayNightCycle } from './dayNight'
import { createBoxZone, EnvironmentModel } from './environment'
import {
  createDefaultDemoWalkingPerson,
  DEFAULT_WALKING_PERSON_PATH,
  WalkingPersonAgent,
} from './walkingPerson'
import { WorldSimulation } from './worldSimulation'

const SEC = 1_000_000_000n

describe('WalkingPersonAgent (step 3.5)', () => {
  it('interpolates waypoints deterministically in ping-pong, loop, and once modes', () => {
    const pingPong = new WalkingPersonAgent({
      id: 'walker-1',
      waypoints: [
        [0, 0, 1],
        [2, 0, 1],
      ],
      speedMps: 1.0,
      loopMode: 'ping-pong',
    })

    // t = 0 s -> [0, 0, 1], moving +X
    const s0 = pingPong.evaluate(0n)
    expect(s0.position[0]).toBeCloseTo(0, 5)
    expect(s0.velocity[0]).toBeCloseTo(1.0, 5)
    expect(s0.isMoving).toBe(true)

    // t = 1 s -> midpoint [1, 0, 1]
    const s1 = pingPong.evaluate(1n * SEC)
    expect(s1.position[0]).toBeCloseTo(1.0, 5)
    expect(s1.position[2]).toBeCloseTo(1.0, 5)

    // t = 3 s -> walked 2 m to [2,0,1] then 1 m back -> [1, 0, 1], moving -X
    const s3 = pingPong.evaluate(3n * SEC)
    expect(s3.position[0]).toBeCloseTo(1.0, 5)
    expect(s3.velocity[0]).toBeCloseTo(-1.0, 5)

    // 'once' mode stops cleanly at the end waypoint
    const once = new WalkingPersonAgent({
      id: 'walker-once',
      waypoints: [
        [0, 0, 1],
        [2, 0, 1],
      ],
      speedMps: 2.0,
      loopMode: 'once',
    })
    const done = once.evaluate(5n * SEC)
    expect(done.position[0]).toBeCloseTo(2.0, 5)
    expect(done.speedMps).toBe(0)
    expect(done.isMoving).toBe(false)

    // 'loop' mode closes the path back to waypoint 0
    const loop = new WalkingPersonAgent({
      id: 'walker-loop',
      waypoints: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
      speedMps: 1.0,
      loopMode: 'loop',
    })
    const lap = loop.evaluate(4n * SEC)
    expect(lap.position[0]).toBeCloseTo(0, 5)
    expect(lap.position[2]).toBeCloseTo(0, 5)
    expect(lap.isMoving).toBe(true)
  })

  it('provides a default demo walking person that sweeps across X in front of z = 1 m', () => {
    const demo = createDefaultDemoWalkingPerson()
    expect(demo.waypoints).toEqual(DEFAULT_WALKING_PERSON_PATH)
    const start = demo.evaluate(0n)
    expect(start.position[0]).toBeCloseTo(-1.5, 5)
    expect(start.position[2]).toBeCloseTo(1.0, 5)

    // At 1.2 m/s, 1.25 s travels 1.5 m -> reaches x = 0, z = 1.0 m right in front of the origin
    const center = demo.evaluate(1_250_000_000n)
    expect(center.position[0]).toBeCloseTo(0, 5)
    expect(center.position[2]).toBeCloseTo(1.0, 5)
    expect(center.collider.aabbMin[1]).toBe(0)
    expect(center.collider.aabbMax[1]).toBeCloseTo(1.7, 5)
  })
})

describe('WorldSimulation — PIR motion & HC-SR04 ultrasonic raycast (step 3.5)', () => {
  it('detects PIR motion only when a moving person enters the sensor FOV and range and is unoccluded', () => {
    const person = new WalkingPersonAgent({
      id: 'p1',
      waypoints: [
        [-3, 0, 2],
        [3, 0, 2],
      ],
      speedMps: 1.0,
      loopMode: 'once',
    })
    const world = new WorldSimulation({ people: [person] })

    const pirOrigin = [0, 0.8, 0] as const
    const pirForward = [0, 0, 1] as const

    // At t = 0 s: person at (-3, 0, 2), angle ~56° off +Z -> outside 40° FOV cone (half-angle 20°)
    const before = world.senseMotion(pirOrigin, pirForward, 40, 5.0, 0n)
    expect(before.detected).toBe(false)

    // At t = 3 s: person crosses directly in front at (0, 0, 2) -> inside FOV and range
    const during = world.senseMotion(pirOrigin, pirForward, 40, 5.0, 3n * SEC)
    expect(during.detected).toBe(true)
    expect(during.nearestDistanceM).toBeCloseTo(2.0, 1)
    expect(during.targetSpeedMps).toBeCloseTo(1.0, 5)

    // Range limit excludes person at 2 m when rangeM is 1.0 m
    const outOfRange = world.senseMotion(pirOrigin, pirForward, 40, 1.0, 3n * SEC)
    expect(outOfRange.detected).toBe(false)

    // Pausing the person stops motion -> PIR no longer detects movement
    person.setPaused(true, 3n * SEC)
    const stationary = world.senseMotion(pirOrigin, pirForward, 40, 5.0, 3n * SEC)
    expect(stationary.detected).toBe(false)
    person.setPaused(false)

    // Adding a wall between the PIR (z=0) and person (z=2) occludes the PIR
    world.addObstacle({
      id: 'wall-1',
      kind: 'wall',
      min: [-2, 0, 0.9],
      max: [2, 2.5, 1.1],
    })
    const occluded = world.senseMotion(pirOrigin, pirForward, 40, 5.0, 3n * SEC)
    expect(occluded.detected).toBe(false)
  })

  it('raycasts ultrasonic beams against the walking person cylinder and static wall obstacles', () => {
    const person = createDefaultDemoWalkingPerson()
    const world = new WorldSimulation({
      people: [person],
      obstacles: [
        {
          id: 'back-wall',
          kind: 'wall',
          min: [-5, 0, 3.0],
          max: [5, 3, 3.2],
        },
      ],
    })

    const sensorPos = [0, 0.8, 0] as const
    const beamDir = [0, 0, 1] as const

    // At t = 0 s: person is at x = -1.5 m -> beam misses person and hits back wall at z = 3.0 m
    const wallHit = world.raycast(sensorPos, beamDir, 4.0, 0n)
    expect(wallHit).not.toBeNull()
    expect(wallHit!.targetId).toBe('back-wall')
    expect(wallHit!.distanceM).toBeCloseTo(3.0, 5)

    // At t = 1.25 s: person is at x = 0, z = 1.0 m with radius 0.25 m -> hits front surface at z = 0.75 m
    const personHit = world.raycast(sensorPos, beamDir, 4.0, 1_250_000_000n)
    expect(personHit).not.toBeNull()
    expect(personHit!.targetId).toBe('person-demo')
    expect(personHit!.targetKind).toBe('person')
    expect(personHit!.distanceM).toBeCloseTo(0.75, 5)
    expect(personHit!.point[2]).toBeCloseTo(0.75, 5)
  })
})

describe('DayNightCycle & determinism (step 3.5)', () => {
  it('drives deterministic diurnal light and temperature curves with accelerated day length', () => {
    // Accelerated: 24 virtual seconds = 24 hours (1 s = 1 hour)
    const cycle = new DayNightCycle({
      startHour: 0,
      dayLengthSimSeconds: 24,
      sunriseHour: 6,
      sunsetHour: 18,
      minLightLux: 5,
      maxLightLux: 1000,
      minTemperatureC: 16,
      maxTemperatureC: 28,
      peakTemperatureHour: 15,
    })

    const midnight = cycle.evaluate(0n)
    expect(midnight.hourOfDay).toBeCloseTo(0, 5)
    expect(midnight.isDaylight).toBe(false)
    expect(midnight.lightLux).toBeCloseTo(5, 5)

    const preDawn = cycle.evaluate(3n * SEC) // 03:00 -> minimum temperature
    expect(preDawn.temperatureC).toBeCloseTo(16, 5)

    const noon = cycle.evaluate(12n * SEC) // 12:00 -> peak solar lux
    expect(noon.isDaylight).toBe(true)
    expect(noon.sunElevation01).toBeCloseTo(1, 5)
    expect(noon.lightLux).toBeCloseTo(1000, 5)
    expect(noon.lightNormalized).toBeCloseTo(1, 5)

    const midAfternoon = cycle.evaluate(15n * SEC) // 15:00 -> peak temperature
    expect(midAfternoon.temperatureC).toBeCloseTo(28, 5)
    expect(midAfternoon.lightLux).toBeGreaterThan(500)

    const night = cycle.evaluate(22n * SEC) // 22:00 -> dark again
    expect(night.isDaylight).toBe(false)
    expect(night.lightLux).toBeCloseTo(5, 5)
  })

  it('wires DayNightCycle into EnvironmentModel and produces bit-identical results across seeded runs', () => {
    const buildWorld = (seed: number) => {
      const env = new EnvironmentModel({
        seed,
        noise: { temperatureC: 0.1 },
        zones: [
          createBoxZone({
            id: 'heated-box',
            center: [5, 1, 0],
            size: [1, 1, 1],
            fields: { temperatureC: 32 },
          }),
        ],
      })
      const cycle = new DayNightCycle({
        startHour: 0,
        dayLengthSimSeconds: 24,
      })
      return new WorldSimulation({
        environment: env,
        dayNight: cycle,
        people: [createDefaultDemoWalkingPerson()],
      })
    }

    const wA = buildWorld(99)
    const wB = buildWorld(99)

    const times = [0n, 1_250_000_000n, 6n * SEC, 12n * SEC, 15n * SEC]
    const traceA = times.map((t) => ({
      env: wA.sampleEnvironment([0, 0.5, 0], t),
      ray: wA.raycast([0, 0.8, 0], [0, 0, 1], 4.0, t),
      motion: wA.senseMotion([0, 0.8, 0], [0, 0, 1], 60, 4.0, t),
    }))
    const traceB = times.map((t) => ({
      env: wB.sampleEnvironment([0, 0.5, 0], t),
      ray: wB.raycast([0, 0.8, 0], [0, 0, 1], 4.0, t),
      motion: wB.senseMotion([0, 0.8, 0], [0, 0, 1], 60, 4.0, t),
    }))

    expect(traceA).toEqual(traceB)
    // Daylight at t = 12 s is far brighter than midnight at t = 0 s
    expect(traceA[3]!.env.lightLux).toBeGreaterThan(traceA[0]!.env.lightLux * 50)
    // Heated box overrides day/night temperature inside the box
    expect(wA.sampleEnvironment([5, 1, 0], 0n).temperatureC).toBeCloseTo(32, 0)
  })
})

describe('moving objects (ADR-103)', () => {
  const S = 1_000_000_000n
  const path: [number, number, number][] = [
    [0, 0, 5],
    [0, 0, 3],
  ]
  const box = { kind: 'box', widthM: 1.8, heightM: 1.5, lengthM: 4.2 } as const
  const car = (extra = {}) =>
    new WalkingPersonAgent({
      id: 'car',
      kind: 'car',
      shape: box,
      wayBack: 'reverse',
      waypoints: path,
      speedMps: 0.5,
      ...extra,
    })

  it('measures to the bumper of a car, and to its side when it is turned', () => {
    const world = new WorldSimulation({ people: [car()] })
    const hit = world.raycast([0, 0.02, 0], [0, 0, 1], 4, 0n)
    expect(hit?.distanceM).toBeCloseTo(2.9, 6)
    expect(hit?.targetKind).toBe('car')
    expect(world.raycast([0, 0.02, 0], [0, 0, 1], 4, 4n * S)?.distanceM).toBeCloseTo(0.9, 6)
    expect(world.raycast([1, 0.02, 0], [0, 0, 1], 4, 0n)).toBeNull()

    const sideways = car({
      waypoints: [
        [0, 0, 3],
        [1, 0, 3],
      ],
    })
    const side = new WorldSimulation({ people: [sideways] })
    expect(side.raycast([0, 0.02, 0], [0, 0, 1], 4, 0n)?.distanceM).toBeCloseTo(2.1, 6)
  })

  it('reverses out of the parking spot, or turns around', () => {
    const back = 5n * S
    expect(Math.abs(car().evaluate(back).yawRad)).toBeCloseTo(Math.PI, 6)
    expect(car({ wayBack: 'turn' }).evaluate(back).yawRad).toBeCloseTo(0, 6)
    expect(car().evaluate(back).velocity[2]).toBeGreaterThan(0)
  })

  it('sees a ball only when the beam crosses it', () => {
    const ball = new WalkingPersonAgent({
      id: 'ball',
      kind: 'ball',
      shape: { kind: 'sphere', radiusM: 0.11 },
      waypoints: [[0, 0, 1]],
    })
    const world = new WorldSimulation({ people: [ball] })
    expect(world.raycast([0, 0.11, 0], [0, 0, 1], 4, 0n)?.distanceM).toBeCloseTo(0.89, 6)
    expect(world.raycast([0.12, 0.11, 0], [0, 0, 1], 4, 0n)).toBeNull()
    expect(world.raycast([0, 0.11, 2], [0, 0, 1], 4, 0n)).toBeNull()
  })

  it('PIR reacts to warm objects only', () => {
    const sense = (warm: boolean) =>
      new WorldSimulation({ people: [car({ warm })] }).senseMotion(
        [0, 0.5, 0],
        [0, 0, 1],
        100,
        7,
        S,
      ).detected
    expect(sense(true)).toBe(true)
    expect(sense(false)).toBe(false)
  })

  it('carries on from the same place after a pause or a speed change', () => {
    const agent = car()
    const z = (t: bigint) => agent.evaluate(t).position[2]
    expect(z(2n * S)).toBeCloseTo(4, 6)
    agent.setPaused(true, 2n * S)
    expect(z(9n * S)).toBeCloseTo(4, 6)
    agent.setPaused(false, 9n * S)
    expect(z(9n * S)).toBeCloseTo(4, 6)
    agent.setSpeedMps(0.1, 10n * S)
    expect(z(10n * S)).toBeCloseTo(3.5, 6)
    expect(z(11n * S)).toBeCloseTo(3.4, 6)
  })

  it('stays at the start when it begins paused', () => {
    expect(car({ paused: true }).evaluate(3n * S).position[2]).toBe(5)
  })
})
