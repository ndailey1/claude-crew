import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/world-preview')
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${scratch}`
  ]
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-screen')
await page.evaluate(() => {
  localStorage.setItem('crew.view', 'map')
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)

// Runs a function against the world engine (debug hook) inside the page.
async function world(src: string, arg: unknown = null): Promise<void> {
  await page.evaluate(
    ([body, a]) => {
      const w = (window as unknown as { __crewWorld: unknown }).__crewWorld
      return new Function('w', 'a', body)(w, a)
    },
    [src, arg] as const
  )
}
const shot = async (file: string, wait = 0, full = false): Promise<void> => {
  await page.waitForTimeout(wait)
  if (full) await page.screenshot({ path: `${shots}/${file}.png` })
  else await page.locator('.cam-screen').screenshot({ path: `${shots}/${file}.png` })
}

await page.click('button[aria-label="Settings"]')
await page
  .locator('.settings label', { hasText: 'Office colours' })
  .locator('select')
  .selectOption({ label: 'Color' })
await page.keyboard.press('Escape')

// Briefing: idle agents gather around the table
await world("w.setBriefing(true, 'researcher')")
await shot('b1-briefing-map', 6000)
await world("w.setView({ mode: 'room', room: 'briefing' })")
await shot('b2-briefing-room', 1500)
await world('w.setBriefing(false, null)')

// Play as the CEO
await page.click('.seg button:text-is("Walk the office")')
await shot('c1-ceo-office', 1500)
const teleport = async (x: number, y: number, dir: string): Promise<void> => {
  await world(
    'Object.assign(w.owner, { x: a.x, y: a.y, nx: a.x, ny: a.y, progress: 0, dir: a.dir, path: [] })',
    {
      x,
      y,
      dir
    }
  )
  await page.waitForTimeout(700)
}
await teleport(19, 17, 'down')
await page.keyboard.down('d')
await page.waitForTimeout(400)
await page.keyboard.up('d')
await shot('c2-ceo-walks-hangout', 600)

// Each game, started from its furniture in the hangout
for (const name of ['tetris', 'asteroids', 'pong', 'pool']) {
  // The game's spot in the current layout, from the world engine (debug hook).
  type Slot = { x: number; y: number; dir: string; tag: string }
  const { x, y, dir } = await page.evaluate((tag) => {
    const w = (
      window as unknown as { __crewWorld: { office: { slots: (r: string, s: string) => Slot[] } } }
    ).__crewWorld
    return w.office.slots('hangout', 'fun').find((s) => s.tag === tag)!
  }, name)
  await teleport(x, y, dir)
  await page.keyboard.press('z')
  await page.waitForSelector('.gb-menu')
  await shot(`g0-${name}-prompt`)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.game-overlay')
  for (let i = 0; i < 12; i++) {
    await page.keyboard.down(i % 2 ? 'ArrowLeft' : 'ArrowUp')
    await page.waitForTimeout(120)
    await page.keyboard.up(i % 2 ? 'ArrowLeft' : 'ArrowUp')
    if (i % 3 === 0) await page.keyboard.press(' ')
  }
  await shot(`g1-${name}`, 400)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}
await shot('c3-full', 300, true)
await app.close()
