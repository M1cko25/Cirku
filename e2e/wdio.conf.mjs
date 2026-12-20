// WebdriverIO + tauri-driver config (Phase 7.4, ADR-076). Windows and Linux only: tauri-driver has
// no macOS support (no WKWebView driver), so macOS stays a manual checklist (e2e/README.md).
// Run `cargo install tauri-driver --locked` first (CI does it; see README for local steps).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? 'cirku.exe' : 'cirku'
// Override with CIRKU_APP to test an installed or custom build.
const application =
  process.env.CIRKU_APP ??
  resolve(here, '..', 'apps', 'desktop', 'src-tauri', 'target', 'release', exe)

let tauriDriver
let exiting = false

function shutdown() {
  exiting = true
  tauriDriver?.kill()
}

export const config = {
  hostname: '127.0.0.1',
  port: 4444,
  specs: ['./specs/**/*.e2e.mjs'],
  maxInstances: 1,
  capabilities: [
    {
      maxInstances: 1,
      'tauri:options': { application },
      // WebdriverIO 9 asks for a WebDriver BiDi session by default; msedgedriver then waits for a
      // browser it launched itself and fails with "DevToolsActivePort file doesn't exist".
      // tauri-driver only speaks classic WebDriver.
      'wdio:enforceWebDriverClassic': true,
    },
  ],
  reporters: ['spec'],
  framework: 'mocha',
  // The first launch unpacks the AVR bundle and the 3D scene boots: be generous.
  mochaOpts: { ui: 'bdd', timeout: 180_000 },
  waitforTimeout: 60_000,

  onPrepare: () => {
    if (!existsSync(application)) {
      throw new Error(
        `Cirku binary not found at ${application}. Build it first: npm run build -- --no-bundle`,
      )
    }
    if (process.env.CIRKU_E2E_BUILD === '1') {
      spawnSync('npm', ['run', 'build', '--', '--no-bundle'], {
        cwd: resolve(here, '..'),
        stdio: 'inherit',
        shell: true,
      })
    }
  },

  // tauri-driver proxies to the OS webview driver: msedgedriver on Windows, WebKitWebDriver on Linux.
  beforeSession: () => {
    // Inherited by tauri-driver, the native driver and the app: the app skips its splash window
    // (commands/splash.rs), which would otherwise be the window the driver talks to.
    process.env.CIRKU_E2E = '1'
    // The USB serial spec's virtual port (socat), which arduino-cli doesn't list (8.13).
    if (process.platform === 'linux') process.env.CIRKU_EXTRA_SERIAL_PORTS = '/tmp/cirku-tty0'
    const driver = process.env.TAURI_DRIVER ?? join(homedir(), '.cargo', 'bin', 'tauri-driver')
    const args = process.env.EDGE_DRIVER ? ['--native-driver', process.env.EDGE_DRIVER] : []
    tauriDriver = spawn(driver, args, { stdio: [null, process.stdout, process.stderr] })
    tauriDriver.on('error', (error) => {
      console.error('tauri-driver error:', error)
      process.exit(1)
    })
    tauriDriver.on('exit', (code) => {
      if (!exiting) {
        console.error('tauri-driver exited with code', code)
        process.exit(1)
      }
    })
  },
  // On failure, print what the app shows so the CI log is enough to debug it.
  afterTest: async (test, _context, { passed }) => {
    if (passed) return
    try {
      const info = await browser.execute(() => ({
        url: location.href,
        title: document.title,
        windows: 0,
        text: document.body?.innerText.slice(0, 1500) ?? '',
        top: document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.outerHTML.slice(0, 300),
      }))
      info.windows = (await browser.getWindowHandles()).length
      console.log(`[e2e debug] ${test.title}\n${JSON.stringify(info, null, 2)}`)
    } catch (error) {
      console.log(`[e2e debug] could not read the page: ${error}`)
    }
  },
  afterSession: () => shutdown(),
}

for (const signal of ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(signal, shutdown)
}
