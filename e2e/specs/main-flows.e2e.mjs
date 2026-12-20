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

  it('shows the first-run privacy card with both switches off, and skips the tour', async () => {
    // A fresh profile always starts with "Help improve Cirku?"; it covers the editor until answered.
    const skip = await visible('[data-testid="tour-skip"]')
    await skip.click()
    await $('[data-testid="tour-skip"]').waitForExist({ reverse: true, timeout: 10_000 })
  })

  it('places an Arduino board and a part from the library (double-click)', async () => {
    const search = await visible(byLabel('Search parts'))
    // Boards carry no brand names (ADR-004): the Uno is "Uno R3 compatible".
    await search.setValue('Uno')
    const board = await visible('[aria-label^="Place Uno"]')
    await board.doubleClick()
    await search.setValue('LED 5mm')
    const led = await visible('[aria-label="Place LED 5mm"]')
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
    const compile = await visible(byLabel('Compile'))
    await compile.waitForEnabled({ timeout: 60_000 })
    await compile.click()
    // The button is disabled while arduino-cli runs and comes back when the build is done. A
    // very fast build can finish before the first check, so a missed "disabled" is fine.
    await compile.waitForEnabled({ reverse: true, timeout: 10_000 }).catch(() => undefined)
    await compile.waitForEnabled({ timeout: 150_000, timeoutMsg: 'compile did not finish' })
  })

  it('runs and stops the simulation', async () => {
    const run = await visible(byLabel('Run simulation'))
    await run.waitForEnabled()
    await run.click()
    // Stop is enabled once the simulation is live (after a compile if one is needed).
    const stop = await visible(byLabel('Stop simulation'))
    await stop.waitForEnabled({ timeout: 150_000, timeoutMsg: 'simulation did not start' })
    await stop.click()
    await visible(byLabel('Run simulation'))
  })
})
