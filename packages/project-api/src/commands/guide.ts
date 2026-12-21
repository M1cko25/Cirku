import { z } from 'zod'
import skill from '../../../../skills/cirku-circuit-builder/SKILL.md?raw'
import { defineCommand } from '../command'

/** The skill without its YAML front matter: what an AI reads before it builds. */
export const BUILDING_GUIDE = skill.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, '')

export const getBuildingGuide = defineCommand({
  name: 'get_building_guide',
  description:
    'How to build a clean, correctly connected circuit in Cirku: breadboard hole coordinates, rail numbering, which parts seat in holes, wire ends, colours, custom parts and the checks to run. Read it once before placing or wiring parts.',
  group: 'inspect',
  mutates: false,
  costly: false,
  input: z.object({}),
  output: z.object({ guide: z.string() }),
  execute(project) {
    return { project, output: { guide: BUILDING_GUIDE } }
  },
})
