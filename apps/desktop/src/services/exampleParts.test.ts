import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { readCirkuPart, writeCirkuPart } from '@cirku/parts/custom'
import { renderSpecPng } from '@cirku/parts/spec'
import { createCustomPartDraft, customPartInputSchema, draftToPackage } from '@cirku/project-api'
import { buildPartSpecInWorker } from '@cirku/scene'
import {
  guideControlExamples,
  keypad4x3Example,
} from '../../../../packages/project-api/src/testing/controlExamples'

/** `examples/custom-parts`: rewrite the files with `CIRKU_WRITE_EXAMPLE_PARTS=1`. */
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../examples/custom-parts')
const WRITE = process.env.CIRKU_WRITE_EXAMPLE_PARTS === '1'

async function buildPackage(file: string, input: Record<string, unknown>) {
  const made = createCustomPartDraft(customPartInputSchema.parse(input), partCatalog)
  if (!made.ok) throw new Error(made.errors.join('\n'))
  const draft = {
    ...made.draft,
    // A fixed id, so importing a newer copy replaces the old one.
    partId: `custom_${file.replaceAll('-', '_')}_example`,
    madeBy: 'Cirku',
  }
  const { glbBytes, geometry } = await buildPartSpecInWorker(draft.spec)
  return draftToPackage(draft, {
    modelGlb: glbBytes,
    thumbnailPng: renderSpecPng(geometry, { width: 160, height: 160, pinDots: false }).png,
    now: '2026-12-22T00:00:00.000Z',
  })
}

describe('example custom parts', () => {
  it.each([
    { file: 'keypad-4x3', input: keypad4x3Example(), controls: 12 },
    { file: 'joystick-module', input: guideControlExamples()[1]!, controls: 3 },
  ])('$file.cirkupart imports with its controls and is up to date', async (example) => {
    const expected = await buildPackage(example.file, example.input)
    const path = resolve(DIR, `${example.file}.cirkupart`)
    if (WRITE) {
      mkdirSync(DIR, { recursive: true })
      writeFileSync(path, writeCirkuPart(expected))
    }
    const read = readCirkuPart(new Uint8Array(readFileSync(path)))
    if (!read.ok) throw new Error(read.error)
    expect(read.pkg.manifest).toEqual(expected.manifest)
    expect(read.pkg.spec).toEqual(expected.spec)
    expect(read.pkg.manifest.controls).toHaveLength(example.controls)
    expect(read.pkg.modelGlb!.byteLength).toBeGreaterThan(1000)
  })
})
