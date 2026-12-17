import { unzipSync } from 'fflate'

/**
 * `pip install` for the simulated Raspberry Pi (Network and Dashboard v1, section F). Only pure
 * Python wheels (`py3-none-any`): downloaded from PyPI with plain `fetch`, unzipped with fflate
 * and written into the Pi's project files under `<piId>/.local/lib/python3/site-packages/…`,
 * which the Pi runtime puts on `sys.path`.
 */

/** Relative to the Pi's home directory. */
export const SITE_PACKAGES_DIR = '.local/lib/python3/site-packages'

export const PYPI_JSON_URL = 'https://pypi.org/pypi'

/** Marker environment of the simulated Pi (Pyodide 314 = CPython 3.14 on aarch64 Linux). */
export const PI_MARKER_ENV: Readonly<Record<string, string>> = {
  python_version: '3.14',
  python_full_version: '3.14.2',
  sys_platform: 'linux',
  platform_system: 'Linux',
  os_name: 'posix',
  platform_machine: 'aarch64',
  implementation_name: 'cpython',
  platform_python_implementation: 'CPython',
}

/** Site-packages of one Pi: paths are relative to the site-packages directory. */
export interface SitePackagesFs {
  list(): Record<string, string>
  write(relPath: string, content: string): void
}

export interface PipDeps {
  readonly fetch: typeof fetch
  readonly fs: SitePackagesFs
  readonly print: (line: string) => void
}

export interface InstalledPackage {
  readonly name: string
  readonly version: string
}

/** PEP 503 normalised name. */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-')
}

export interface Requirement {
  readonly name: string
  readonly extras: readonly string[]
  readonly marker: string | null
}

export function parseRequirement(spec: string): Requirement | null {
  const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*([^;]*?)\s*(?:;(.*))?$/.exec(spec)
  if (!m) return null
  const extras = m[2]
    ? m[2]
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
  return { name: m[1]!, extras, marker: m[4]?.trim() || null }
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

function compare(left: string, op: string, right: string, versions: boolean): boolean {
  if (op === 'in') return right.includes(left)
  if (op === 'not in') return !right.includes(left)
  const c = versions ? compareVersions(left, right) : left.localeCompare(right)
  switch (op) {
    case '==':
    case '===':
      return versions ? c === 0 : left === right
    case '!=':
      return versions ? c !== 0 : left !== right
    case '<':
      return c < 0
    case '<=':
      return c <= 0
    case '>':
      return c > 0
    case '>=':
    case '~=':
      return c >= 0
    default:
      return false
  }
}

const CLAUSE =
  /^\s*(?:(\w+)|["']([^"']*)["'])\s*(===|==|!=|<=|>=|~=|<|>|not\s+in|in)\s*(?:(\w+)|["']([^"']*)["'])\s*$/

/**
 * Evaluate a simple PEP 508 marker (`and` / `or` of comparisons; parentheses are ignored).
 * Anything mentioning `extra`, or that cannot be parsed, is false: such dependencies are skipped.
 */
export function evaluateMarker(
  marker: string,
  env: Readonly<Record<string, string>> = PI_MARKER_ENV,
): boolean {
  if (/\bextra\b/.test(marker)) return false
  const flat = marker.replace(/[()]/g, ' ')
  return flat.split(/\s+or\s+/).some((conj) =>
    conj.split(/\s+and\s+/).every((clause) => {
      const m = CLAUSE.exec(clause)
      if (!m) return false
      const [, lVar, lStr, rawOp, rVar, rStr] = m
      const op = rawOp!.replace(/\s+/g, ' ')
      const left = lVar !== undefined ? env[lVar] : lStr
      const right = rVar !== undefined ? env[rVar] : rStr
      if (left === undefined || right === undefined) return false
      const versions = /version/.test(lVar ?? rVar ?? '')
      return compare(left, op, right, versions)
    }),
  )
}

export interface PypiFile {
  readonly filename: string
  readonly url: string
  readonly packagetype?: string
}

/** A pure-Python wheel of the release, preferring `py3-none-any`. */
export function pickPureWheel(files: readonly PypiFile[]): PypiFile | null {
  const wheels = files.filter((f) => f.filename.endsWith('.whl'))
  return (
    wheels.find((f) => /-py3-none-any\.whl$/.test(f.filename)) ??
    wheels.find((f) => /-py2\.py3-none-any\.whl$/.test(f.filename)) ??
    wheels.find((f) => /-(?:py3\d*|py2\.py3)-none-any\.whl$/.test(f.filename)) ??
    null
  )
}

/** Installed distributions, from `<name>-<version>.dist-info/METADATA`. */
export function listInstalled(files: Readonly<Record<string, string>>): InstalledPackage[] {
  const out: InstalledPackage[] = []
  for (const [path, content] of Object.entries(files)) {
    const m = /^([^/]+)\.dist-info\/METADATA$/.exec(path)
    if (!m) continue
    const name = /^Name:\s*(.+)$/m.exec(content)?.[1]?.trim() ?? m[1]!.split('-')[0]!
    const version = /^Version:\s*(.+)$/m.exec(content)?.[1]?.trim() ?? m[1]!.split('-')[1] ?? ''
    out.push({ name, version })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function decodeText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

interface PypiJson {
  info: { name: string; version: string; requires_dist?: string[] | null }
  urls: PypiFile[]
}

export class PipError extends Error {}

/**
 * Install packages and their dependencies (latest versions; version specifiers are not solved).
 * Returns the names installed by this call.
 */
export async function installPackages(names: readonly string[], deps: PipDeps): Promise<string[]> {
  const installed = new Set(listInstalled(deps.fs.list()).map((p) => normalizeName(p.name)))
  const done: string[] = []
  const seen = new Set<string>()
  const queue: string[] = [...names]

  while (queue.length > 0) {
    const raw = queue.shift()!
    const req = parseRequirement(raw)
    if (!req) throw new PipError(`Invalid requirement: '${raw}'`)
    const key = normalizeName(req.name)
    if (seen.has(key)) continue
    seen.add(key)
    if (installed.has(key)) {
      deps.print(`Requirement already satisfied: ${req.name}`)
      continue
    }

    deps.print(`Collecting ${req.name}`)
    let res: Response
    try {
      res = await deps.fetch(`${PYPI_JSON_URL}/${encodeURIComponent(req.name)}/json`)
    } catch {
      throw new PipError(`Could not reach PyPI to look up ${req.name} (are you online?)`)
    }
    if (res.status === 404) {
      throw new PipError(`No matching distribution found for ${req.name}`)
    }
    if (!res.ok) throw new PipError(`PyPI answered ${res.status} for ${req.name}`)
    const meta = (await res.json()) as PypiJson
    const wheel = pickPureWheel(meta.urls)
    if (!wheel) {
      throw new PipError(
        `${meta.info.name} ${meta.info.version} has no pure-Python wheel (py3-none-any). ` +
          'Packages with C extensions cannot be installed on the simulated Pi.',
      )
    }

    deps.print(`  Downloading ${wheel.filename}`)
    let bytes: Uint8Array
    try {
      const wheelRes = await deps.fetch(wheel.url)
      if (!wheelRes.ok) throw new Error(String(wheelRes.status))
      bytes = new Uint8Array(await wheelRes.arrayBuffer())
    } catch {
      throw new PipError(`Could not download ${wheel.filename}`)
    }

    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(bytes)
    } catch {
      throw new PipError(`${wheel.filename} is not a valid wheel`)
    }
    let skipped = 0
    for (const [path, data] of Object.entries(entries)) {
      if (path.endsWith('/') || path.includes('..')) continue
      const text = decodeText(data)
      if (text === null) {
        skipped++
        continue
      }
      deps.fs.write(path, text)
    }
    if (skipped > 0) deps.print(`  (skipped ${skipped} binary file${skipped === 1 ? '' : 's'})`)

    installed.add(key)
    done.push(`${meta.info.name}-${meta.info.version}`)

    for (const spec of meta.info.requires_dist ?? []) {
      const dep = parseRequirement(spec)
      if (!dep) continue
      if (dep.marker && !evaluateMarker(dep.marker)) continue
      queue.push(dep.name)
    }
  }

  if (done.length > 0) deps.print(`Successfully installed ${done.join(' ')}`)
  return done
}

/** The `pip` command line: `install <pkg>...`, `list`. */
export async function pipCommand(args: readonly string[], deps: PipDeps): Promise<void> {
  const [sub, ...rest] = args
  if (sub === 'install') {
    const names = rest.filter((a) => !a.startsWith('-'))
    if (names.length === 0) {
      deps.print('ERROR: You must give at least one requirement to install')
      return
    }
    try {
      await installPackages(names, deps)
    } catch (err) {
      deps.print(`ERROR: ${err instanceof Error ? err.message : String(err)}`)
    }
    return
  }
  if (sub === 'list' || sub === 'freeze') {
    const pkgs = listInstalled(deps.fs.list())
    if (sub === 'freeze') {
      for (const p of pkgs) deps.print(`${p.name}==${p.version}`)
      return
    }
    const width = Math.max(7, ...pkgs.map((p) => p.name.length))
    deps.print(`${'Package'.padEnd(width)} Version`)
    deps.print(`${'-'.repeat(width)} -------`)
    for (const p of pkgs) deps.print(`${p.name.padEnd(width)} ${p.version}`)
    return
  }
  deps.print('Usage: pip install <package>...  |  pip list')
  deps.print(
    'Only pure-Python packages (py3-none-any wheels) can be installed on the simulated Pi.',
  )
}
