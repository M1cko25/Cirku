import { describe, expect, it } from 'vitest'
import { parseMessage } from './messageFormat'

const find = (n: string) => (n === 'led1' ? 'led1' : null)

describe('parseMessage', () => {
  it('links part names in backticks and keeps other code inline', () => {
    const [block] = parseMessage('Wire `led1` to `D13` now', find)
    expect(block).toEqual({
      kind: 'prose',
      parts: [
        { kind: 'text', text: 'Wire ' },
        { kind: 'part', text: 'led1', partId: 'led1' },
        { kind: 'text', text: ' to ' },
        { kind: 'code', text: 'D13' },
        { kind: 'text', text: ' now' },
      ],
    })
  })

  it('splits fenced code, including one that is still streaming', () => {
    const blocks = parseMessage('Try:\n```cpp\nvoid setup() {}\n```\nDone', find)
    expect(blocks.map((b) => b.kind)).toEqual(['prose', 'code', 'prose'])
    expect(blocks[1]).toMatchObject({ kind: 'code', language: 'cpp', text: 'void setup() {}' })
    const open = parseMessage('Try:\n```cpp\nvoid', find)
    expect(open[1]).toMatchObject({ kind: 'code', text: 'void' })
  })
})
