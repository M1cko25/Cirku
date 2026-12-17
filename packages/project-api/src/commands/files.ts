import { z } from 'zod'
import { deviceSchema, type Device, type ProjectFile } from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

export const writeFile = defineCommand({
  name: 'write_file',
  description:
    'Create or update a source file in the project (e.g. "uno-1/sketch.ino"). Pass content: null to delete.',
  group: 'code',
  mutates: true,
  costly: false,
  input: z.object({
    path: z.string().min(1),
    content: z.string().nullable(),
  }),
  execute(project, { path, content }) {
    const existing = project.files.find((f) => f.path === path)
    let nextFiles: ProjectFile[]
    if (content === null) {
      nextFiles = project.files.filter((f) => f.path !== path)
    } else if (existing) {
      nextFiles = project.files.map((f) => (f.path === path ? { path, content } : f))
    } else {
      nextFiles = [...project.files, { path, content }]
    }
    return {
      project: { ...project, files: nextFiles },
      output: { path },
      inverse: {
        name: 'write_file',
        input: { path, content: existing ? existing.content : null },
      },
    }
  },
})

export const renameFile = defineCommand({
  name: 'rename_file',
  description:
    'Rename or move a source file (e.g. "pi-1/main.py" to "pi-1/app.py"). A device whose main file it was follows it.',
  group: 'code',
  mutates: true,
  costly: false,
  input: z.object({
    from: z.string().min(1),
    to: z.string().min(1),
  }),
  execute(project, { from, to }) {
    if (!project.files.some((f) => f.path === from)) throw new CommandError(`No file "${from}".`)
    if (from === to) throw new CommandError('The new name is the same as the old one.')
    if (project.files.some((f) => f.path === to)) {
      throw new CommandError(`A file "${to}" already exists.`)
    }
    return {
      project: {
        ...project,
        files: project.files.map((f) => (f.path === from ? { ...f, path: to } : f)),
        devices: project.devices.map((d) => (d.mainFile === from ? { ...d, mainFile: to } : d)),
      },
      output: { path: to },
      inverse: { name: 'rename_file', input: { from: to, to: from } },
    }
  },
})

export const registerDevice = defineCommand({
  name: 'register_device',
  description:
    'Register a programmable board device linking a placed partInstanceId to its main source file.',
  group: 'code',
  mutates: true,
  costly: false,
  input: deviceSchema,
  execute(project, device: Device) {
    if (!project.parts.some((p) => p.id === device.partInstanceId)) {
      throw new CommandError(`No part with id "${device.partInstanceId}".`)
    }
    const existing = project.devices.find((d) => d.partInstanceId === device.partInstanceId)
    const nextDevices = existing
      ? project.devices.map((d) => (d.partInstanceId === device.partInstanceId ? device : d))
      : [...project.devices, device]
    return {
      project: { ...project, devices: nextDevices },
      output: { device },
      inverse: existing
        ? { name: 'register_device', input: existing }
        : { name: 'unregister_device', input: { partInstanceId: device.partInstanceId } },
    }
  },
})

export const unregisterDevice = defineCommand({
  name: 'unregister_device',
  description: 'Remove the firmware device binding for a placed part.',
  group: 'code',
  mutates: true,
  costly: false,
  input: z.object({ partInstanceId: z.string().min(1) }),
  execute(project, { partInstanceId }) {
    const existing = project.devices.find((d) => d.partInstanceId === partInstanceId)
    if (!existing) throw new CommandError(`No device bound to part "${partInstanceId}".`)
    return {
      project: {
        ...project,
        devices: project.devices.filter((d) => d.partInstanceId !== partInstanceId),
      },
      output: {},
      inverse: { name: 'register_device', input: existing },
    }
  },
})
