import { PI_HOME } from '@/services/piFiles'

/**
 * A small pretend shell for the Raspberry Pi Terminal tab (Network and Dashboard v1, section F).
 * Pure: it talks to the Pi's project files through `PiFs`, to the simulation through
 * `PiShellActions`, and writes ANSI text through `write`. The xterm component only forwards keys.
 */

export interface PiFs {
  /** Every file of this Pi, keyed by its path on the Pi (`/home/pi/...`). */
  list(): Record<string, string>
  write(piPath: string, content: string): void
  remove(piPath: string): void
  /** A shared project opened read-only: no writes. */
  readonly readOnly: boolean
}

export interface PiShellActions {
  /** `python3 <file>`: make the Pi run this file and start the simulation. False = did not start. */
  runFile(piPath: string): Promise<boolean> | boolean
  /** Ctrl+C while a program runs. */
  stop(): void
  /** True while a simulation session exists (compiling, running or paused). */
  isSimActive(): boolean
  /** `pip ...`; prints through `print`. */
  pip?(args: string[], print: (text: string) => void): Promise<void>
}

export interface PiShellOptions {
  readonly hostname: string
  readonly fs: PiFs
  readonly actions: PiShellActions
  readonly write: (ansi: string) => void
}

export type PiShellMode = 'prompt' | 'running' | 'busy' | 'nano'

/** Placeholder file that keeps an otherwise empty directory (project files are flat paths). */
export const DIR_KEEP_FILE = '.keep'

const ESC = '\x1b'
const RESET = `${ESC}[0m`
const BLUE = `${ESC}[1;34m`
const GREEN = `${ESC}[1;32m`
const RED = `${ESC}[31m`
const DIM = `${ESC}[2m`

export const PI_SHELL_HELP = [
  "Cirku Pi shell: a small simulated shell over this Pi's project files.",
  '',
  '  ls [-a] [dir]        list files            cd [dir]         change directory',
  '  pwd                  current directory     cat <file>...    print files',
  '  mkdir [-p] <dir>     make a directory      rm [-r] <path>   remove files',
  '  touch <file>         create an empty file  echo text > file write (>> appends)',
  '  nano <file>          edit (Ctrl+O save, Ctrl+X exit)',
  '  python3 <file>       run a file on this Pi (Ctrl+C stops the simulation)',
  '  pip install <pkg>    install a pure-Python package from PyPI;  pip list',
  '  clear                clear the screen',
].join('\r\n')

/** Split raw terminal input into keys: escape sequences stay whole. */
export function splitKeys(data: string): string[] {
  return data.match(/\x1b\[[0-9;?]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b[\s\S]?|[\s\S]/gu) ?? []
}

/** Strip ANSI escape sequences (tests and length maths). */
export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z~]|\x1b[()][A-Za-z0-9]|\x1b[=>78]/g, '')
}

/** Normalise `.`, `..` and duplicate slashes; relative paths resolve against `cwd`. */
export function resolvePath(cwd: string, path: string): string {
  const parts = (path.startsWith('/') ? path : `${cwd}/${path}`).split('/')
  const out: string[] = []
  for (const p of parts) {
    if (!p || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  return `/${out.join('/')}`
}

export interface ShellToken {
  readonly text: string
  /** True for an unquoted `>` or `>>`. */
  readonly redirect?: boolean
}

/** Shell-like word splitting: quotes, backslash escapes, `~` and `>`/`>>`. */
export function tokenize(line: string): ShellToken[] {
  const tokens: ShellToken[] = []
  let cur = ''
  let has = false
  let quote: '"' | "'" | null = null
  let startUnquoted = true
  const push = () => {
    if (!has) return
    let text = cur
    if (startUnquoted && (text === '~' || text.startsWith('~/'))) text = PI_HOME + text.slice(1)
    tokens.push({ text })
    cur = ''
    has = false
    startUnquoted = true
  }
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quote) {
      if (ch === quote) quote = null
      else if (ch === '\\' && quote === '"' && i + 1 < line.length) cur += line[++i]
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      if (!has) startUnquoted = false
      quote = ch
      has = true
    } else if (ch === '\\' && i + 1 < line.length) {
      cur += line[++i]
      has = true
    } else if (ch === ' ' || ch === '\t') {
      push()
    } else if (ch === '>') {
      push()
      const append = line[i + 1] === '>'
      if (append) i++
      tokens.push({ text: append ? '>>' : '>', redirect: true })
    } else {
      cur += ch
      has = true
    }
  }
  push()
  return tokens
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

/** The nano-style editor, drawn full screen in the alternate buffer. */
export class NanoEditor {
  lines: string[]
  row = 0
  col = 0
  private top = 0
  dirty = false
  message = ''
  private confirmExit = false

  constructor(
    readonly path: string,
    content: string,
    readonly isNew: boolean,
    private readonly readOnly = false,
  ) {
    this.lines = content.split('\n')
    if (content.endsWith('\n') && this.lines.length > 1) this.lines.pop()
    if (isNew) this.message = '[ New File ]'
  }

  get content(): string {
    return `${this.lines.join('\n')}\n`
  }

  markSaved() {
    this.dirty = false
    this.message = `[ Wrote ${this.lines.length} line${this.lines.length === 1 ? '' : 's'} ]`
  }

  /** Handle one key. `save` = write `content` to disk; `exit` = close the editor. */
  handleKey(key: string): 'save' | 'save-exit' | 'exit' | null {
    if (this.confirmExit) {
      this.confirmExit = false
      if (key === 'y' || key === 'Y') return 'save-exit'
      if (key === 'n' || key === 'N') return 'exit'
      this.message = '[ Cancelled ]'
      return null
    }
    this.message = ''
    const line = this.lines[this.row] ?? ''
    switch (key) {
      case '\x0f': // Ctrl+O
        if (this.readOnly) {
          this.message = '[ Read-only project: cannot save ]'
          return null
        }
        return 'save'
      case '\x18': // Ctrl+X
        if (this.dirty && !this.readOnly) {
          this.confirmExit = true
          this.message = 'Save modified buffer?  Y Yes  N No  (any other key cancels)'
          return null
        }
        return 'exit'
      case '\r':
      case '\n':
        this.lines.splice(this.row, 1, line.slice(0, this.col), line.slice(this.col))
        this.row++
        this.col = 0
        this.dirty = true
        break
      case '\x7f':
      case '\b':
        if (this.col > 0) {
          this.lines[this.row] = line.slice(0, this.col - 1) + line.slice(this.col)
          this.col--
          this.dirty = true
        } else if (this.row > 0) {
          const prev = this.lines[this.row - 1]!
          this.lines.splice(this.row - 1, 2, prev + line)
          this.row--
          this.col = prev.length
          this.dirty = true
        }
        break
      case `${ESC}[3~`: // Delete
        if (this.col < line.length) {
          this.lines[this.row] = line.slice(0, this.col) + line.slice(this.col + 1)
          this.dirty = true
        } else if (this.row < this.lines.length - 1) {
          this.lines.splice(this.row, 2, line + this.lines[this.row + 1])
          this.dirty = true
        }
        break
      case `${ESC}[A`:
      case `${ESC}OA`:
        if (this.row > 0) this.row--
        break
      case `${ESC}[B`:
      case `${ESC}OB`:
        if (this.row < this.lines.length - 1) this.row++
        break
      case `${ESC}[C`:
      case `${ESC}OC`:
        if (this.col < line.length) this.col++
        else if (this.row < this.lines.length - 1) {
          this.row++
          this.col = 0
        }
        break
      case `${ESC}[D`:
      case `${ESC}OD`:
        if (this.col > 0) this.col--
        else if (this.row > 0) {
          this.row--
          this.col = this.lines[this.row]!.length
        }
        break
      case `${ESC}[H`:
      case `${ESC}OH`:
      case '\x01':
        this.col = 0
        break
      case `${ESC}[F`:
      case `${ESC}OF`:
      case '\x05':
        this.col = line.length
        break
      case '\t':
        this.insert('    ')
        break
      default:
        if (key.length > 0 && !key.startsWith(ESC) && key >= ' ') this.insert(key)
    }
    this.col = Math.min(this.col, (this.lines[this.row] ?? '').length)
    return null
  }

  private insert(text: string) {
    const line = this.lines[this.row] ?? ''
    this.lines[this.row] = line.slice(0, this.col) + text + line.slice(this.col)
    this.col += text.length
    this.dirty = true
  }

  /** Full redraw for a `cols` × `rows` terminal. */
  render(cols: number, rows: number): string {
    const textRows = Math.max(1, rows - 3)
    if (this.row < this.top) this.top = this.row
    if (this.row >= this.top + textRows) this.top = this.row - textRows + 1
    const fit = (s: string) => (s.length > cols ? s.slice(0, cols) : s)
    const title = `  Cirku nano   ${baseName(this.path)}${this.dirty ? '   Modified' : ''}`
    let out = `${ESC}[H${ESC}[7m${fit(title).padEnd(cols)}${RESET}`
    for (let i = 0; i < textRows; i++) {
      const line = this.lines[this.top + i]
      out += `${ESC}[${i + 2};1H${ESC}[K${line === undefined ? '' : fit(line)}`
    }
    const msg = this.message ? `${ESC}[7m${fit(this.message)}${RESET}` : ''
    out += `${ESC}[${rows - 1};1H${ESC}[K${msg}`
    out += `${ESC}[${rows};1H${ESC}[K${fit(`${ESC}[7m^O${RESET} Write Out   ${ESC}[7m^X${RESET} Exit`)}`
    const cursorCol = Math.min(this.col, cols - 1) + 1
    out += `${ESC}[${this.row - this.top + 2};${cursorCol}H`
    return out
  }
}

export class PiShell {
  cwd = PI_HOME
  mode: PiShellMode = 'prompt'
  private buffer = ''
  private history: string[] = []
  private historyIndex = -1
  private nano: NanoEditor | null = null
  private cols = 80
  private rows = 24
  /** Program output that arrived while nano was open; printed when it closes. */
  private pendingOutput: string[] = []

  constructor(private readonly opts: PiShellOptions) {}

  get hostname(): string {
    return this.opts.hostname
  }

  private write(text: string) {
    this.opts.write(text)
  }

  private println(text = '') {
    this.write(`${text.replace(/\r?\n/g, '\r\n')}\r\n`)
  }

  promptText(): string {
    const dir =
      this.cwd === PI_HOME
        ? '~'
        : this.cwd.startsWith(`${PI_HOME}/`)
          ? `~${this.cwd.slice(PI_HOME.length)}`
          : this.cwd
    return `${GREEN}pi@${this.opts.hostname}${RESET}:${BLUE}${dir}${RESET} $ `
  }

  /** Greeting and first prompt. */
  start() {
    this.println(`${DIM}Cirku simulated Raspberry Pi · type 'help' for commands${RESET}`)
    this.write(this.promptText())
  }

  resize(cols: number, rows: number) {
    this.cols = Math.max(20, cols)
    this.rows = Math.max(6, rows)
    if (this.mode === 'nano' && this.nano) this.write(this.nano.render(this.cols, this.rows))
  }

  // ---- simulation hooks (called by the terminal host) ----

  /** The simulation started (Run or `python3`): program output follows. */
  beginRun(label: string) {
    if (this.mode === 'running') return
    if (this.mode === 'prompt') {
      this.buffer = ''
      this.write(`\r\n${DIM}[Run] python3 ${label}${RESET}\r\n`)
    }
    if (this.mode !== 'nano') this.mode = 'running'
  }

  /** The simulation stopped: back to the prompt. */
  endRun() {
    if (this.mode !== 'running') return
    this.mode = 'prompt'
    this.write(this.promptText())
  }

  /** A line the Pi printed (stdout / stderr). */
  printOutput(text: string) {
    const line = `${text.replace(/\r?\n/g, '\r\n')}\r\n`
    if (this.mode === 'nano') {
      this.pendingOutput.push(line)
      return
    }
    if (this.mode === 'prompt') {
      // Output with no run attached (e.g. a late line): keep the prompt line intact.
      this.write(`\r${ESC}[K${line}${this.promptText()}${this.buffer}`)
      return
    }
    this.write(line)
  }

  // ---- input ----

  handleInput(data: string) {
    for (const key of splitKeys(data)) this.handleKey(key)
  }

  private handleKey(key: string) {
    if (this.mode === 'nano') return this.handleNanoKey(key)
    if (this.mode === 'running') {
      if (key === '\x03') {
        this.write('^C\r\n')
        this.opts.actions.stop()
      }
      return
    }
    if (this.mode === 'busy') return

    switch (key) {
      case '\r':
      case '\n': {
        const line = this.buffer
        this.buffer = ''
        this.write('\r\n')
        if (line.trim()) {
          if (this.history[this.history.length - 1] !== line) this.history.push(line)
          if (this.history.length > 200) this.history.shift()
        }
        this.historyIndex = -1
        void this.execute(line)
        return
      }
      case '\x7f':
      case '\b':
        if (this.buffer.length > 0) {
          this.buffer = [...this.buffer].slice(0, -1).join('')
          this.write('\b \b')
        }
        return
      case '\x03':
        this.buffer = ''
        this.write(`^C\r\n${this.promptText()}`)
        return
      case '\x0c':
        this.write(`${ESC}[2J${ESC}[3J${ESC}[H${this.promptText()}${this.buffer}`)
        return
      case '\t':
        this.complete()
        return
      case `${ESC}[A`:
      case `${ESC}OA`:
        if (this.history.length === 0) return
        this.historyIndex =
          this.historyIndex < 0 ? this.history.length - 1 : Math.max(0, this.historyIndex - 1)
        this.replaceBuffer(this.history[this.historyIndex] ?? '')
        return
      case `${ESC}[B`:
      case `${ESC}OB`:
        if (this.historyIndex < 0) return
        this.historyIndex++
        if (this.historyIndex >= this.history.length) {
          this.historyIndex = -1
          this.replaceBuffer('')
        } else this.replaceBuffer(this.history[this.historyIndex] ?? '')
        return
      default:
        if (key.startsWith(ESC) || key < ' ') return
        this.buffer += key
        this.write(key)
    }
  }

  private replaceBuffer(next: string) {
    this.buffer = next
    this.write(`\r${ESC}[K${this.promptText()}${next}`)
  }

  /** Tab: complete the last word against file names when there is exactly one match. */
  private complete() {
    const m = /(\S*)$/.exec(this.buffer)
    const word = m?.[1] ?? ''
    const slash = word.lastIndexOf('/')
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : ''
    const prefix = word.slice(slash + 1)
    const dir = resolvePath(
      this.cwd,
      dirPart.startsWith('~') ? PI_HOME + dirPart.slice(1) : dirPart || '.',
    )
    const matches = this.entries(dir, prefix.startsWith('.')).filter((e) =>
      e.name.startsWith(prefix),
    )
    if (matches.length !== 1) return
    const match = matches[0]!
    const rest = match.name.slice(prefix.length) + (match.dir ? '/' : ' ')
    this.buffer += rest
    this.write(rest)
  }

  // ---- file system view ----

  private files(): Record<string, string> {
    return this.opts.fs.list()
  }

  private dirs(): Set<string> {
    const set = new Set<string>(['/', '/home', PI_HOME])
    for (const path of Object.keys(this.files())) {
      let p = parentOf(path)
      while (p.length > 1 && !set.has(p)) {
        set.add(p)
        p = parentOf(p)
      }
    }
    return set
  }

  private isDir(path: string): boolean {
    return this.dirs().has(path)
  }

  private isFile(path: string): boolean {
    return path in this.files()
  }

  private entries(dir: string, all: boolean): { name: string; dir: boolean }[] {
    const out = new Map<string, boolean>()
    const prefix = dir === '/' ? '/' : `${dir}/`
    for (const d of this.dirs()) {
      if (d !== dir && d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) {
        out.set(d.slice(prefix.length), true)
      }
    }
    for (const f of Object.keys(this.files())) {
      if (f.startsWith(prefix) && !f.slice(prefix.length).includes('/')) {
        out.set(f.slice(prefix.length), false)
      }
    }
    return [...out.entries()]
      .filter(([name]) => name !== DIR_KEEP_FILE && (all || !name.startsWith('.')))
      .map(([name, isDir]) => ({ name, dir: isDir }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private canWrite(path: string, cmd: string): boolean {
    if (this.opts.fs.readOnly) {
      this.println(`${cmd}: read-only project (opened from a share link)`)
      return false
    }
    if (!path.startsWith(`${PI_HOME}/`)) {
      this.println(`${cmd}: cannot write '${path}': Permission denied`)
      return false
    }
    return true
  }

  // ---- commands ----

  async execute(line: string): Promise<void> {
    const tokens = tokenize(line)
    if (tokens.length === 0) {
      this.write(this.promptText())
      return
    }
    const redirectAt = tokens.findIndex((t) => t.redirect)
    const words = (redirectAt >= 0 ? tokens.slice(0, redirectAt) : tokens).map((t) => t.text)
    const redirect =
      redirectAt >= 0
        ? { append: tokens[redirectAt]!.text === '>>', target: tokens[redirectAt + 1]?.text }
        : null
    const [cmd = '', ...args] = words

    let output: string[] = []
    const print = (text: string) => output.push(text)
    let keepPrompt = true

    try {
      switch (cmd) {
        case 'help':
          print(PI_SHELL_HELP)
          break
        case 'pwd':
          print(this.cwd)
          break
        case 'whoami':
          print('pi')
          break
        case 'hostname':
          print(this.opts.hostname)
          break
        case 'clear':
          this.write(`${ESC}[2J${ESC}[3J${ESC}[H`)
          break
        case 'ls':
          this.ls(args, print)
          break
        case 'cd':
          this.cd(args)
          break
        case 'cat':
          this.cat(args, print)
          break
        case 'mkdir':
          this.mkdir(args)
          break
        case 'rm':
          this.rm(args)
          break
        case 'touch':
          for (const a of args) {
            const path = resolvePath(this.cwd, a)
            if (this.isFile(path) || this.isDir(path)) continue
            if (!this.canWrite(path, 'touch')) break
            this.opts.fs.write(path, '')
          }
          break
        case 'echo':
          print(args.join(' '))
          break
        case 'nano':
          keepPrompt = !this.openNano(args)
          break
        case 'python':
        case 'python3':
          if (args[0] === '-m' && args[1] === 'pip') {
            keepPrompt = await this.pip(args.slice(2))
            break
          }
          keepPrompt = !(await this.python(args))
          break
        case 'pip':
        case 'pip3':
          keepPrompt = await this.pip(args)
          break
        case 'exit':
        case 'logout':
          print('This is a simulated Pi: close the tab or switch boards instead.')
          break
        default:
          print(`bash: ${cmd}: command not found`)
      }
    } catch (err) {
      print(`${cmd}: ${err instanceof Error ? err.message : String(err)}`)
    }

    if (redirect && cmd === 'echo') {
      const target = redirect.target
      if (!target) {
        output = ["bash: syntax error near unexpected token `newline'"]
      } else {
        const path = resolvePath(this.cwd, target)
        if (this.isDir(path)) output = [`bash: ${target}: Is a directory`]
        else if (this.canWrite(path, 'bash')) {
          const text = `${output.join('\n')}\n`
          const prev = this.files()[path]
          this.opts.fs.write(path, redirect.append && prev !== undefined ? prev + text : text)
          output = []
        } else output = []
      }
    } else if (redirect) {
      output.unshift(`bash: redirection is only supported for echo in this simulator`)
    }

    for (const text of output) this.println(text)
    if (keepPrompt && this.mode === 'prompt') this.write(this.promptText())
  }

  private ls(args: string[], print: (s: string) => void) {
    const all = args.some((a) => a.startsWith('-') && a.includes('a'))
    const targets = args.filter((a) => !a.startsWith('-'))
    if (targets.length === 0) targets.push('.')
    for (const t of targets) {
      const path = resolvePath(this.cwd, t)
      if (this.isFile(path)) {
        print(t)
        continue
      }
      if (!this.isDir(path)) {
        print(`ls: cannot access '${t}': No such file or directory`)
        continue
      }
      if (targets.length > 1) print(`${t}:`)
      const list = this.entries(path, all)
      if (list.length > 0) {
        print(list.map((e) => (e.dir ? `${BLUE}${e.name}${RESET}` : e.name)).join('  '))
      }
    }
  }

  private cd(args: string[]) {
    const target = args[0] ?? PI_HOME
    const path = resolvePath(this.cwd, target)
    if (this.isDir(path)) this.cwd = path
    else if (this.isFile(path)) throw new Error(`${target}: Not a directory`)
    else throw new Error(`${target}: No such file or directory`)
  }

  private cat(args: string[], print: (s: string) => void) {
    for (const a of args) {
      const path = resolvePath(this.cwd, a)
      const content = this.files()[path]
      if (content !== undefined) print(content.endsWith('\n') ? content.slice(0, -1) : content)
      else if (this.isDir(path)) print(`cat: ${a}: Is a directory`)
      else print(`cat: ${a}: No such file or directory`)
    }
  }

  private mkdir(args: string[]) {
    const parents = args.includes('-p')
    for (const a of args.filter((x) => !x.startsWith('-'))) {
      const path = resolvePath(this.cwd, a)
      if (this.isDir(path) || this.isFile(path)) {
        if (!parents) throw new Error(`cannot create directory '${a}': File exists`)
        continue
      }
      if (!parents && !this.isDir(parentOf(path))) {
        throw new Error(`cannot create directory '${a}': No such file or directory`)
      }
      if (!this.canWrite(path, 'mkdir')) return
      this.opts.fs.write(`${path}/${DIR_KEEP_FILE}`, '')
    }
  }

  private rm(args: string[]) {
    const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a))
    const force = args.some((a) => /^-[a-zA-Z]*f/.test(a))
    for (const a of args.filter((x) => !x.startsWith('-'))) {
      const path = resolvePath(this.cwd, a)
      if (this.isFile(path)) {
        if (!this.canWrite(path, 'rm')) return
        this.opts.fs.remove(path)
        continue
      }
      if (this.isDir(path)) {
        if (!recursive) throw new Error(`cannot remove '${a}': Is a directory`)
        if (path === PI_HOME || !path.startsWith(`${PI_HOME}/`)) {
          throw new Error(`refusing to remove '${a}'`)
        }
        if (!this.canWrite(path, 'rm')) return
        for (const f of Object.keys(this.files())) {
          if (f.startsWith(`${path}/`)) this.opts.fs.remove(f)
        }
        if (this.cwd === path || this.cwd.startsWith(`${path}/`)) this.cwd = parentOf(path)
        continue
      }
      if (!force) throw new Error(`cannot remove '${a}': No such file or directory`)
    }
  }

  /** True when the editor opened (the editor owns the screen until Ctrl+X). */
  private openNano(args: string[]): boolean {
    const target = args.find((a) => !a.startsWith('-'))
    if (!target) {
      this.println('nano: give a file name, e.g. nano main.py')
      return false
    }
    const path = resolvePath(this.cwd, target)
    if (this.isDir(path)) {
      this.println(`nano: ${target}: Is a directory`)
      return false
    }
    if (!path.startsWith(`${PI_HOME}/`)) {
      this.println(`nano: ${target}: Permission denied`)
      return false
    }
    const content = this.files()[path]
    this.nano = new NanoEditor(path, content ?? '', content === undefined, this.opts.fs.readOnly)
    this.mode = 'nano'
    this.write(`${ESC}[?1049h${ESC}[2J`)
    this.write(this.nano.render(this.cols, this.rows))
    return true
  }

  private handleNanoKey(key: string) {
    const nano = this.nano
    if (!nano) return
    const result = nano.handleKey(key)
    if (result === 'save' || result === 'save-exit') {
      // Missing parent directories simply appear with the file (project paths are flat).
      this.opts.fs.write(nano.path, nano.content)
      nano.markSaved()
    }
    if (result === 'exit' || result === 'save-exit') {
      this.nano = null
      this.mode = 'prompt'
      this.write(`${ESC}[?1049l`)
      for (const line of this.pendingOutput.splice(0)) this.write(line)
      this.write(this.promptText())
      return
    }
    this.write(nano.render(this.cols, this.rows))
  }

  /** True when a program started (the prompt comes back when the run ends). */
  private async python(args: string[]): Promise<boolean> {
    const file = args.find((a) => !a.startsWith('-'))
    if (args[0] === '--version' || args[0] === '-V') {
      this.println('Python 3.14 (Pyodide, simulated)')
      return false
    }
    if (!file) {
      this.println('Interactive Python is not available in the simulator.')
      this.println('Write your code in a file (nano main.py) and run it with: python3 main.py')
      return false
    }
    const path = resolvePath(this.cwd, file)
    if (!this.isFile(path)) {
      this.println(`python3: can't open file '${path}': [Errno 2] No such file or directory`)
      return false
    }
    if (this.opts.actions.isSimActive()) {
      this.println(
        'python3: the simulation is already running; stop it first (Stop in the top bar)',
      )
      return false
    }
    this.mode = 'running'
    let started = false
    try {
      started = await this.opts.actions.runFile(path)
    } catch (err) {
      this.println(`${RED}${err instanceof Error ? err.message : String(err)}${RESET}`)
    }
    if (!started && this.mode === 'running') {
      this.mode = 'prompt'
      this.println('python3: the simulation did not start (see the error above the panel)')
      return false
    }
    return true
  }

  /** Runs pip; returns true when the prompt should be printed afterwards. */
  private async pip(args: string[]): Promise<boolean> {
    const pip = this.opts.actions.pip
    if (!pip) {
      this.println('pip: not available')
      return true
    }
    if (this.opts.fs.readOnly && args[0] === 'install') {
      this.println('pip: read-only project (opened from a share link)')
      return true
    }
    this.mode = 'busy'
    try {
      await pip(args, (text) => this.println(text))
    } catch (err) {
      this.println(`${RED}ERROR: ${err instanceof Error ? err.message : String(err)}${RESET}`)
    } finally {
      if (this.mode === 'busy') this.mode = 'prompt'
    }
    return true
  }
}
