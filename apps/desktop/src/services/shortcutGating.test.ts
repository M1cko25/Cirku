import { describe, expect, it } from 'vitest'
import { isTypingTarget, resolveToolShortcut } from './shortcutGating'

const free = { typing: false, mod: false, alt: false, locked: false, hasSelection: true }

describe('tool shortcuts', () => {
  it('maps H, V, G, R, W to Hand, Select, Move, Rotate, Wire (any case)', () => {
    expect(resolveToolShortcut('h', free)).toBe('hand')
    expect(resolveToolShortcut('V', free)).toBe('select')
    expect(resolveToolShortcut('g', free)).toBe('move')
    expect(resolveToolShortcut('r', free)).toBe('rotate')
    expect(resolveToolShortcut('w', free)).toBe('wire')
    expect(resolveToolShortcut('x', free)).toBeNull()
  })

  it('does nothing while typing, or with Ctrl/Cmd/Alt held', () => {
    for (const key of ['h', 'v', 'g', 'r', 'w']) {
      expect(resolveToolShortcut(key, { ...free, typing: true })).toBeNull()
      expect(resolveToolShortcut(key, { ...free, mod: true })).toBeNull()
      expect(resolveToolShortcut(key, { ...free, alt: true })).toBeNull()
    }
  })

  it('keeps Hand and Select while the simulation runs but locks Move, Rotate and Wire', () => {
    const locked = { ...free, locked: true }
    expect(resolveToolShortcut('h', locked)).toBe('hand')
    expect(resolveToolShortcut('v', locked)).toBe('select')
    expect(resolveToolShortcut('g', locked)).toBeNull()
    expect(resolveToolShortcut('r', locked)).toBeNull()
    expect(resolveToolShortcut('w', locked)).toBeNull()
  })

  it('Rotate needs a selection', () => {
    expect(resolveToolShortcut('r', { ...free, hasSelection: false })).toBeNull()
  })
})

describe('typing targets', () => {
  it('treats inputs, textareas, selects, contenteditable and Monaco as typing', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true)
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true)
    expect(isTypingTarget(document.createElement('select'))).toBe(true)

    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    // jsdom does not implement isContentEditable; the attribute check below covers real browsers
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    expect(isTypingTarget(editable)).toBe(true)

    const monaco = document.createElement('div')
    monaco.className = 'monaco-editor'
    const widget = document.createElement('div')
    monaco.appendChild(widget)
    expect(isTypingTarget(widget)).toBe(true)
  })

  it('does not treat the canvas, buttons or null as typing', () => {
    expect(isTypingTarget(document.createElement('canvas'))).toBe(false)
    expect(isTypingTarget(document.createElement('button'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
