import { describe, expect, it, vi } from 'vitest'
import { NanoEditor, PiShell, resolvePath, stripAnsi, tokenize, type PiFs } from './piShell'

function memFs(initial: Record<string, string> = {}, readOnly = false) {
  const files: Record<string, string> = { ...initial }
  const fs: PiFs = {
    list: () => ({ ...files }),
    write: (p, c) => {
      files[p] = c
    },
    remove: (p) => {
      delete files[p]
    },
    readOnly,
  }
  return { files, fs }
}

function setup(initial: Record<string, string> = { '/home/pi/main.py': 'print("hi")\n' }) {
  const { files, fs } = memFs(initial)
  let out = ''
  const actions = {
    runFile: vi.fn(async () => true),
    stop: vi.fn(),
    isSimActive: vi.fn(() => false),
    pip: vi.fn(async (args: string[], print: (s: string) => void) =>
      print(`pip ${args.join(' ')}`),
    ),
  }
  const shell = new PiShell({ hostname: 'cirku-pi4', fs, actions, write: (s) => (out += s) })
  const run = async (line: string) => {
    out = ''
    await shell.execute(line)
    return stripAnsi(out)
  }
  return { shell, files, actions, run, output: () => stripAnsi(out), reset: () => (out = '') }
}

describe('piShell helpers', () => {
  it('resolves paths and tokenizes quotes, ~ and redirects', () => {
    expect(resolvePath('/home/pi', '../pi/./a//b/..')).toBe('/home/pi/a')
    expect(resolvePath('/home/pi/x', '/etc')).toBe('/etc')
    expect(tokenize(`echo "a b" 'c' ~/x>>out.txt`)).toEqual([
      { text: 'echo' },
      { text: 'a b' },
      { text: 'c' },
      { text: '/home/pi/x' },
      { text: '>>', redirect: true },
      { text: 'out.txt' },
    ])
  })
})

describe('PiShell', () => {
  it('shows the Pi prompt', () => {
    const { shell, output } = setup()
    shell.start()
    expect(output()).toContain('pi@cirku-pi4:~ $ ')
  })

  it('ls, pwd, cd, mkdir and cat over the project files', async () => {
    const { run, files, shell } = setup({
      '/home/pi/main.py': 'print("hi")\n',
      '/home/pi/lib/util.py': 'X = 1\n',
      '/home/pi/.local/lib/python3/site-packages/a.py': '',
    })
    expect(await run('ls')).toContain('lib  main.py')
    expect(await run('ls')).not.toContain('.local')
    expect(await run('ls -a')).toContain('.local')
    expect(await run('pwd')).toContain('/home/pi')

    expect(await run('mkdir data')).toContain('pi@cirku-pi4:~ $')
    expect(files['/home/pi/data/.keep']).toBe('')
    expect(await run('ls')).toContain('data')
    expect(await run('mkdir data')).toContain('File exists')
    expect(await run('mkdir a/b')).toContain('No such file or directory')
    await run('mkdir -p a/b')
    expect(files['/home/pi/a/b/.keep']).toBe('')

    expect(await run('cd lib')).toContain('pi@cirku-pi4:~/lib $')
    expect(shell.cwd).toBe('/home/pi/lib')
    expect(await run('cat util.py')).toContain('X = 1')
    expect(await run('cat ../main.py')).toContain('print("hi")')
    expect(await run('cat nope.py')).toContain('No such file or directory')
    await run('cd')
    expect(shell.cwd).toBe('/home/pi')
    expect(await run('cd main.py')).toContain('Not a directory')
  })

  it('echo with > and >>, touch and rm', async () => {
    const { run, files } = setup()
    await run('echo hello world > notes.txt')
    expect(files['/home/pi/notes.txt']).toBe('hello world\n')
    await run('echo again >> notes.txt')
    expect(files['/home/pi/notes.txt']).toBe('hello world\nagain\n')
    expect(await run('echo plain')).toContain('plain')

    await run('touch empty.py')
    expect(files['/home/pi/empty.py']).toBe('')

    await run('rm notes.txt')
    expect(files['/home/pi/notes.txt']).toBeUndefined()
    await run('mkdir -p d/e')
    await run('echo x > d/e/f.txt')
    expect(await run('rm d')).toContain('Is a directory')
    await run('rm -r d')
    expect(Object.keys(files).some((f) => f.startsWith('/home/pi/d/'))).toBe(false)
    expect(await run('rm missing')).toContain('No such file or directory')
    expect(await run('echo x > /etc/passwd')).toContain('Permission denied')
  })

  it('python3 <file> sets the entry and enters running mode; Ctrl+C stops', async () => {
    const { run, actions, shell, output, reset } = setup()
    const text = await run('python3 main.py')
    expect(actions.runFile).toHaveBeenCalledWith('/home/pi/main.py')
    expect(shell.mode).toBe('running')
    expect(text).not.toContain('$ ')

    reset()
    shell.printOutput('hi')
    expect(output()).toBe('hi\r\n')
    shell.handleInput('\x03')
    expect(actions.stop).toHaveBeenCalled()
    shell.endRun()
    expect(shell.mode).toBe('prompt')
    expect(output()).toContain('pi@cirku-pi4:~ $')

    expect(await run('python3 nope.py')).toContain("can't open file")
    expect(await run('python3')).toContain('Interactive Python is not available')
  })

  it('Run from the top bar prints a run header and output', () => {
    const { shell, output } = setup()
    shell.beginRun('main.py')
    shell.printOutput('Blinking GPIO17')
    expect(output()).toContain('[Run] python3 main.py')
    expect(output()).toContain('Blinking GPIO17')
  })

  it('line editing: typing, backspace, Enter runs; history with arrow up', async () => {
    const { shell, files } = setup()
    shell.handleInput('echo ab\x7fc > t.txt\r')
    await vi.waitFor(() => expect(files['/home/pi/t.txt']).toBe('ac\n'))
    shell.handleInput('\x1b[A')
    expect(shell['buffer']).toBe('echo ac > t.txt')
  })

  it('pip forwards to the pip action', async () => {
    const { run, actions } = setup()
    expect(await run('pip install requests')).toContain('pip install requests')
    expect(actions.pip).toHaveBeenCalledWith(['install', 'requests'], expect.any(Function))
  })

  it('unknown commands and read-only projects', async () => {
    const { run } = setup()
    expect(await run('foo')).toContain('bash: foo: command not found')
    const ro = memFs({}, true)
    let out = ''
    const shell = new PiShell({
      hostname: 'cirku-pi5',
      fs: ro.fs,
      actions: { runFile: () => true, stop: () => {}, isSimActive: () => false },
      write: (s) => (out += s),
    })
    await shell.execute('touch a.py')
    expect(stripAnsi(out)).toContain('read-only')
    expect(ro.files['/home/pi/a.py']).toBeUndefined()
  })

  it('nano opens full screen, saves with Ctrl+O and exits with Ctrl+X', async () => {
    const { shell, files } = setup()
    shell.resize(40, 10)
    await shell.execute('nano new.py')
    expect(shell.mode).toBe('nano')
    shell.handleInput('x = 1\rprint(x)')
    shell.handleInput('\x0f')
    expect(files['/home/pi/new.py']).toBe('x = 1\nprint(x)\n')
    shell.handleInput('\x18')
    expect(shell.mode).toBe('prompt')
  })

  it('nano asks before discarding changes', async () => {
    const { shell, files } = setup()
    await shell.execute('nano main.py')
    shell.handleInput('# ')
    shell.handleInput('\x18')
    expect(shell.mode).toBe('nano')
    shell.handleInput('y')
    expect(shell.mode).toBe('prompt')
    expect(files['/home/pi/main.py']).toBe('# print("hi")\n')
  })
})

describe('NanoEditor', () => {
  it('edits lines with Enter, Backspace and arrows', () => {
    const ed = new NanoEditor('/home/pi/a.py', 'ab\ncd\n', false)
    ed.handleKey('\x1b[B')
    ed.handleKey('\x1b[F')
    ed.handleKey('!')
    ed.handleKey('\x1b[A')
    ed.handleKey('\x1b[H')
    ed.handleKey('\x7f')
    expect(ed.content).toBe('ab\ncd!\n')
    ed.handleKey('\x1b[B')
    ed.handleKey('\x1b[H')
    ed.handleKey('\x7f')
    expect(ed.content).toBe('abcd!\n')
    expect(ed.dirty).toBe(true)
    expect(stripAnsi(ed.render(30, 8))).toContain('Modified')
  })
})
