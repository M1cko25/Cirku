import { describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import {
  evaluateMarker,
  listInstalled,
  parseRequirement,
  pickPureWheel,
  pipCommand,
  type SitePackagesFs,
} from './pipInstall'

function wheel(name: string, version: string, files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {}
  for (const [p, c] of Object.entries(files)) entries[p] = strToU8(c)
  entries[`${name}-${version}.dist-info/METADATA`] = strToU8(
    `Metadata-Version: 2.1\nName: ${name}\nVersion: ${version}\n`,
  )
  return zipSync(entries)
}

interface FakePackage {
  version: string
  requires?: string[]
  files: { filename: string; body?: Uint8Array }[]
}

function fakeFetch(pkgs: Record<string, FakePackage>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input)
    const json = /^https:\/\/pypi\.org\/pypi\/([^/]+)\/json$/.exec(url)
    if (json) {
      const pkg = pkgs[decodeURIComponent(json[1]!)]
      if (!pkg) return new Response('not found', { status: 404 })
      return new Response(
        JSON.stringify({
          info: { name: json[1], version: pkg.version, requires_dist: pkg.requires ?? null },
          urls: pkg.files.map((f) => ({
            filename: f.filename,
            url: `https://files.pythonhosted.org/x/${f.filename}`,
          })),
        }),
        { status: 200 },
      )
    }
    for (const pkg of Object.values(pkgs)) {
      const f = pkg.files.find((x) => url.endsWith(`/${x.filename}`))
      if (f?.body) return new Response(f.body.slice().buffer, { status: 200 })
    }
    return new Response('missing', { status: 404 })
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

function memSite(initial: Record<string, string> = {}) {
  const files: Record<string, string> = { ...initial }
  const fs: SitePackagesFs = {
    list: () => ({ ...files }),
    write: (p, c) => {
      files[p] = c
    },
  }
  return { files, fs }
}

describe('pipInstall helpers', () => {
  it('parses requirements and evaluates markers for the Pi', () => {
    expect(parseRequirement('idna<4,>=2.5')).toEqual({ name: 'idna', extras: [], marker: null })
    expect(parseRequirement('PySocks!=1.5.7 ; extra == "socks"')?.marker).toBe('extra == "socks"')
    expect(parseRequirement('foo[bar,baz] (>=1)')?.extras).toEqual(['bar', 'baz'])
    expect(evaluateMarker('extra == "socks"')).toBe(false)
    expect(evaluateMarker('platform_system == "Windows"')).toBe(false)
    expect(evaluateMarker('sys_platform == "linux"')).toBe(true)
    expect(evaluateMarker('python_version < "3.11"')).toBe(false)
    expect(evaluateMarker('python_version >= "3.8" and os_name == "posix"')).toBe(true)
    expect(evaluateMarker('python_version < "3.8" or sys_platform != "win32"')).toBe(true)
  })

  it('picks a pure wheel only', () => {
    expect(
      pickPureWheel([
        { filename: 'x-1.tar.gz', url: '' },
        { filename: 'x-1-cp314-cp314-manylinux.whl', url: '' },
        { filename: 'x-1-py2.py3-none-any.whl', url: '' },
      ])?.filename,
    ).toBe('x-1-py2.py3-none-any.whl')
    expect(pickPureWheel([{ filename: 'x-1-cp314-cp314-win_amd64.whl', url: '' }])).toBeNull()
  })
})

describe('pipCommand', () => {
  it('installs a wheel and its dependencies, skipping extras and installed ones', async () => {
    const fetch = fakeFetch({
      tinylib: {
        version: '1.2.0',
        requires: ['helper>=1', 'winonly; platform_system == "Windows"', 'socks; extra == "s"'],
        files: [
          { filename: 'tinylib-1.2.0.tar.gz' },
          {
            filename: 'tinylib-1.2.0-py3-none-any.whl',
            body: wheel('tinylib', '1.2.0', { 'tinylib/__init__.py': 'VALUE = 42\n' }),
          },
        ],
      },
      helper: {
        version: '0.1',
        files: [
          {
            filename: 'helper-0.1-py3-none-any.whl',
            body: wheel('helper', '0.1', { 'helper.py': 'def f(): pass\n' }),
          },
        ],
      },
    })
    const site = memSite()
    const lines: string[] = []
    await pipCommand(['install', 'tinylib'], { fetch, fs: site.fs, print: (l) => lines.push(l) })

    expect(site.files['tinylib/__init__.py']).toBe('VALUE = 42\n')
    expect(site.files['helper.py']).toBe('def f(): pass\n')
    expect(site.files['tinylib-1.2.0.dist-info/METADATA']).toContain('Name: tinylib')
    expect(lines).toContain('Collecting tinylib')
    expect(lines).toContain('Successfully installed tinylib-1.2.0 helper-0.1')
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('winonly'))
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('socks'))

    lines.length = 0
    await pipCommand(['install', 'helper'], { fetch, fs: site.fs, print: (l) => lines.push(l) })
    expect(lines).toEqual(['Requirement already satisfied: helper'])

    lines.length = 0
    await pipCommand(['list'], { fetch, fs: site.fs, print: (l) => lines.push(l) })
    expect(lines.join('\n')).toMatch(/helper\s+0\.1/)
    expect(lines.join('\n')).toMatch(/tinylib\s+1\.2\.0/)
    expect(listInstalled(site.files)).toHaveLength(2)
  })

  it('fails clearly for packages without a pure wheel and unknown packages', async () => {
    const fetch = fakeFetch({
      numpyish: { version: '2.0', files: [{ filename: 'numpyish-2.0-cp314-cp314-linux.whl' }] },
    })
    const site = memSite()
    const lines: string[] = []
    await pipCommand(['install', 'numpyish'], { fetch, fs: site.fs, print: (l) => lines.push(l) })
    expect(lines.at(-1)).toMatch(/ERROR: numpyish 2\.0 has no pure-Python wheel/)
    await pipCommand(['install', 'nothere'], { fetch, fs: site.fs, print: (l) => lines.push(l) })
    expect(lines.at(-1)).toBe('ERROR: No matching distribution found for nothere')
    expect(Object.keys(site.files)).toEqual([])
  })
})
