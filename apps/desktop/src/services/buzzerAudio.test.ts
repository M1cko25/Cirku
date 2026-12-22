import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BuzzerAudioController, buzzerTones } from './buzzerAudio'

class FakeParam {
  value = 0
  setValueAtTime(v: number) {
    this.value = v
  }
}
class FakeOsc {
  frequency = new FakeParam()
  type = ''
  gain: FakeGain | null = null
  connect(g: FakeGain) {
    this.gain = g
  }
  start() {}
}
class FakeGain {
  gain = new FakeParam()
  connect() {}
}
let oscs: FakeOsc[] = []
class FakeContext {
  state = 'running'
  currentTime = 0
  destination = {}
  createGain() {
    return new FakeGain()
  }
  createOscillator() {
    const o = new FakeOsc()
    oscs.push(o)
    return o
  }
}
const heard = () => oscs.filter((o) => (o.gain?.gain.value ?? 0) > 0).map((o) => o.frequency.value)

describe('BuzzerAudioController', () => {
  beforeEach(() => {
    oscs = []
    vi.stubGlobal('AudioContext', FakeContext)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('plays every sounding buzzer at once and changes notes in place', () => {
    const audio = new BuzzerAudioController()
    audio.update([
      { id: 'a', frequencyHz: 262, volume: 1 },
      { id: 'b', frequencyHz: 330, volume: 1 },
    ])
    expect(heard()).toEqual([262, 330])
    audio.update([{ id: 'a', frequencyHz: 392, volume: 1 }])
    expect(heard()).toEqual([392])
    audio.silence()
    expect(heard()).toEqual([])
    audio.update([{ id: 'b', frequencyHz: 440, volume: 1 }])
    expect(heard()).toEqual([440])
    expect(oscs).toHaveLength(2)
  })

  it('picks the active buzzers out of the part visuals', () => {
    expect(
      buzzerTones({
        on: { kind: 'buzzer', active: true, frequencyHz: 2300, volume: 1 },
        off: { kind: 'buzzer', active: false, frequencyHz: 0, volume: 0 },
        rly: { kind: 'relay', energized: true, activeContact: 'NO' },
      }),
    ).toEqual([{ id: 'on', frequencyHz: 2300, volume: 1 }])
  })
})
