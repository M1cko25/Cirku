import { realNetworkSchema } from '@cirku/project-format'
import { defineCommand } from '../command'

/**
 * Real-internet bridge settings (Phase 8, 8.1/8.6, ADR-077). User-only: the assistant and MCP
 * clients cannot call it (see `USER_ONLY_COMMANDS`), so an AI can never open the project to the
 * internet or mark a host as allowed.
 */
export const setRealNetwork = defineCommand({
  name: 'set_real_network',
  description:
    'Turn the real-internet bridge on or off and set which hosts are real or simulated. User only.',
  group: 'build',
  mutates: true,
  costly: false,
  input: realNetworkSchema.nullable(),
  execute(project, settings) {
    const prev = project.realNetwork ?? null
    const next = { ...project }
    if (settings === null) delete next.realNetwork
    else next.realNetwork = settings
    return {
      project: next,
      output: { realNetwork: settings },
      inverse: { name: 'set_real_network', input: prev },
    }
  },
})
