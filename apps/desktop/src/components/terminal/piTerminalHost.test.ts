import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import { stripAnsi } from '@/services/piShell'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import { createPiTerminalHost } from './piTerminalHost'

describe('piTerminalHost', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function setup() {
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()
    projectStore.run('add_part', { id: 'pi-1', partId: 'pi5', name: 'Pi 5' })
    projectStore.setFileContent('pi-1/main.py', 'print("hi")\n')
    projectStore.setFileContent('pi-1/app.py', 'print("app")\n')
    const setPiEntry = vi.spyOn(simStore, 'setPiEntry')
    const start = vi.spyOn(simStore, 'startOrResume').mockImplementation(async () => {
      simStore.status = 'running'
      return true
    })
    const stop = vi.spyOn(simStore, 'stop').mockImplementation(() => {
      simStore.status = 'idle'
    })
    const onSerial = vi.spyOn(simStore, 'onSerialLine')
    const host = createPiTerminalHost({ projectStore, simStore, platform: createMockPlatform() })
    const session = host.session('pi-1')!
    let out = ''
    session.attach((s) => (out += s))
    const emitSerial = (boardId: string, text: string) =>
      onSerial.mock.calls[0]![0](boardId, { id: 1, timeNs: 0n, timestamp: '00:00.000', text })
    return {
      projectStore,
      simStore,
      host,
      session,
      setPiEntry,
      start,
      stop,
      emitSerial,
      out: () => stripAnsi(out),
    }
  }

  it('uses the Pi 5 hostname and edits the Pi project files', async () => {
    const { session, projectStore } = setup()
    expect(stripAnsi(session.scrollback())).toContain('pi@cirku-pi5:~ $')
    await session.shell.execute('echo x = 1 > lib.py')
    expect(projectStore.project.files.find((f) => f.path === 'pi-1/lib.py')?.content).toBe(
      'x = 1\n',
    )
    await session.shell.execute('rm lib.py')
    expect(projectStore.project.files.some((f) => f.path === 'pi-1/lib.py')).toBe(false)
  })

  it('python3 <file> sets the entry, starts the run and prints the Pi output', async () => {
    const { session, setPiEntry, start, stop, emitSerial, out } = setup()
    await session.shell.execute('python3 app.py')
    expect(setPiEntry).toHaveBeenCalledWith('pi-1', '/home/pi/app.py')
    expect(start).toHaveBeenCalled()
    expect(session.shell.mode).toBe('running')

    // A serial line from the Pi reaches its terminal
    emitSerial('pi-1', 'app')
    expect(out()).toContain('app\r\n')

    session.shell.handleInput('\x03')
    expect(stop).toHaveBeenCalled()
    await nextTick()
    expect(session.shell.mode).toBe('prompt')
    expect(setPiEntry).toHaveBeenLastCalledWith('pi-1', null)
  })

  it('the top bar Run prints a run header in the terminal', async () => {
    const { session, simStore, out } = setup()
    simStore.status = 'running'
    await nextTick()
    expect(out()).toContain('[Run] python3 main.py')
    expect(session.shell.mode).toBe('running')
  })
})
