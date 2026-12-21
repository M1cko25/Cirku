import { describe, expect, it } from 'vitest'
import { highlightLines } from './highlight'

describe('highlightLines', () => {
  it('colours Arduino keywords, numbers, strings and comments', () => {
    const [line] = highlightLines('int x = 13; // pin "a"', 'arduino')
    expect(line!.find((t) => t.text === 'int')?.kind).toBe('keyword')
    expect(line!.find((t) => t.text === '13')?.kind).toBe('number')
    expect(line!.at(-1)).toEqual({ kind: 'comment', text: '// pin "a"' })
  })

  it('keeps a /* block */ comment across lines and marks #include', () => {
    const lines = highlightLines('#include <Servo.h>\n/* a\nb */ int y;', 'arduino')
    expect(lines[0]![0]!.kind).toBe('preproc')
    expect(lines[1]![0]!.kind).toBe('comment')
    expect(lines[2]![0]).toEqual({ kind: 'comment', text: 'b */' })
    expect(lines[2]!.some((t) => t.text === 'int' && t.kind === 'keyword')).toBe(true)
  })

  it('handles Python comments and strings, and round-trips the text', () => {
    const src = 'import time\nprint("hi")  # say hi'
    const lines = highlightLines(src, 'micropython')
    expect(lines[0]![0]).toEqual({ kind: 'keyword', text: 'import' })
    expect(lines[1]!.find((t) => t.kind === 'string')?.text).toBe('"hi"')
    expect(lines.map((l) => l.map((t) => t.text).join('')).join('\n')).toBe(src)
  })
})
