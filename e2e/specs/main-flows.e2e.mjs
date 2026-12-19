// Main flows through the real app (Phase 7.4): open, place parts, wire, compile, run.
// Selectors come from the app source (aria-labels and data-testid). If a flow breaks after a UI
// change, fix the selector here rather than loosening the assertion.
const byLabel = (label) => `[aria-label="${label}"]`

async function visible(selector, timeout = 60_000) {
  const el = await $(selector)
  await el.waitForDisplayed({ timeout })
  return el
}

describe('Cirku main flows', () => {
  it('opens the app and shows the editor', async () => {
    await visible('[data-testid="viewport-3d"]', 120_000)
    await visible(byLabel('Parts library'))
    expect(await browser.getTitle()).toContain('Cirku')
  })

  it('places an Arduino board and a part from the library (double-click)', async () => {
    const search = await visible(byLabel('Search parts'))
    await search.setValue('Uno')
    const board = await visible('[aria-label^="Place Arduino"]')
    await board.doubleClick()
    await search.setValue('LED')
    const led = await visible('[aria-label^="Place "]')
    await led.doubleClick()
    // Placed parts have no test id yet; give the scene a moment, then check no drop warning showed.
    await browser.pause(1500)
    expect(await $('[data-testid="drop-notice"]').isExisting()).toBe(false)
  })

  it('switches to the Wire tool', async () => {
    const wire = await visible(byLabel('Wire'))
    await wire.click()
    expect(await wire.getAttribute('aria-pressed')).toBe('true')
    // Dragging between two pin holes on the canvas is not reliable through WebDriver; the wiring
    // result itself is covered by the headless sim tests (chunk D) and the manual checklist.
  })

  it('compiles the default sketch locally', async () => {
    const compile = await visible('button=Compile')
    await compile.click()
    // The button is disabled while arduino-cli runs and comes back when the build is done.
    await browser.waitUntil(async () => await compile.isEnabled(), {
      timeout: 150_000,
      timeoutMsg: 'compile did not finish',
    })
  })

  it('runs and stops the simulation', async () => {
    const run = await visible(byLabel('Run simulation'))
    await run.click()
    const stop = await visible(byLabel('Stop simulation'))
    await stop.click()
    await visible(byLabel('Run simulation'))
  })
})
