// Real boards over USB (Phase 8 step 8.13, ADR-085): the Serial Monitor reads and writes a real
// serial port. Linux only: socat makes a virtual serial pair, the app sees one end through
// CIRKU_EXTRA_SERIAL_PORTS (set in wdio.conf.mjs) and this test plays the board on the other end.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, constants, existsSync, openSync, readSync, writeSync } from 'node:fs'

const APP_END = '/tmp/cirku-tty0'
const BOARD_END = '/tmp/cirku-tty1'
const byLabel = (label) => `[aria-label="${label}"]`

async function visibleOne(selector, timeout = 60_000) {
  let found
  await browser.waitUntil(
    async () => {
      for (const el of await $$(selector)) {
        if (await el.isDisplayed()) {
          found = el
          return true
        }
      }
      return false
    },
    { timeout, timeoutMsg: `${selector} not shown` },
  )
  return found
}

/** Reads what the app sent to the "board" until `text` shows up. */
async function readBoardUntil(fd, text, timeout = 15_000) {
  const buf = Buffer.alloc(256)
  let got = ''
  const end = Date.now() + timeout
  while (Date.now() < end && !got.includes(text)) {
    try {
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n > 0) got += buf.toString('utf8', 0, n)
    } catch (err) {
      if (err.code !== 'EAGAIN') throw err
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  return got
}

describe('Real board serial (virtual port)', function () {
  let socat
  let boardFd

  before(async function () {
    const hasSocat = spawnSync('socat', ['-V']).status === 0
    if (process.platform !== 'linux' || !hasSocat) this.skip()
    socat = spawn('socat', [`pty,raw,echo=0,link=${APP_END}`, `pty,raw,echo=0,link=${BOARD_END}`])
    await browser.waitUntil(() => existsSync(APP_END) && existsSync(BOARD_END), {
      timeout: 10_000,
      timeoutMsg: 'socat did not create the virtual serial pair',
    })
    // O_NONBLOCK so reads don't hang the test when the app sent nothing yet.
    boardFd = openSync(BOARD_END, constants.O_RDWR | constants.O_NONBLOCK | constants.O_NOCTTY)
  })

  after(() => {
    if (boardFd !== undefined) closeSync(boardFd)
    socat?.kill()
  })

  it('opens the editor', async () => {
    await (await $('[data-testid="viewport-3d"]')).waitForDisplayed({ timeout: 120_000 })
    const skip = await $('[data-testid="tour-skip"]')
    if (await skip.isExisting()) await skip.click()
  })

  it('lists the virtual port and shows it in the Serial Monitor', async () => {
    // Opening the port menu polls for ports (the app listed them before socat started).
    const menu = await visibleOne(byLabel('Choose board and port'))
    await menu.click()
    await browser.pause(2500)
    await browser.keys('Escape')

    const tab = await visibleOne('button[role="tab"]*=Serial monitor')
    await tab.click()
    const source = await visibleOne('[data-testid="serial-source"]')
    await browser.waitUntil(
      async () =>
        (await source.$$('option')).length > 0 &&
        (await source.$(`option[value="real:${APP_END}"]`).isExisting()),
      { timeout: 20_000, timeoutMsg: 'virtual port not listed in Serial source' },
    )
    await source.selectByAttribute('value', `real:${APP_END}`)
    await visibleOne('[data-testid="real-board-badge"]')
    const reset = await visibleOne(byLabel('Reset board'))
    await reset.waitForEnabled({ timeout: 15_000, timeoutMsg: 'real port did not open' })
  })

  it('shows what the board prints', async () => {
    writeSync(boardFd, 'hello from a real board\n')
    await browser.waitUntil(
      async () => (await $('body').getText()).includes('hello from a real board'),
      { timeout: 15_000, timeoutMsg: 'board output did not reach the Serial Monitor' },
    )
  })

  it('sends typed text to the board', async () => {
    const input = await visibleOne(byLabel('Send to board'))
    await input.waitForEnabled({ timeout: 10_000 })
    await input.setValue('ping')
    await browser.keys('Enter')
    const got = await readBoardUntil(boardFd, 'ping')
    expect(got).toContain('ping')
  })
})
