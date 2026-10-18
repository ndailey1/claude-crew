// Keys on the map, without any Claude calls: W A S D walk the Owner and the arrows don't; the
// arrows steer a menu even when a button elsewhere has focus. Throwaway userData, window off-screen.
//   npx electron-vite build && USER_DATA=<scratch> npx tsx scripts/keys-check.mts
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
rmSync(userData, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (actual !== userData) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1500)

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
type Pos = { x: number; y: number }
const owner = (): Promise<Pos> =>
  page.evaluate(() => {
    const w = (window as unknown as { __crewWorld: { owner: { x: number; y: number } } })
      .__crewWorld
    return { x: w.owner.x, y: w.owner.y }
  })
const hold = async (key: string, ms: number): Promise<void> => {
  await page.keyboard.down(key)
  await page.waitForTimeout(ms)
  await page.keyboard.up(key)
  await page.waitForTimeout(400)
}

// Start walking from the footer button, so a button outside the map has focus.
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(600)
const p0 = await owner()
await hold('ArrowLeft', 500)
await hold('ArrowDown', 500)
const p1 = await owner()
check(
  'Arrow keys do not walk',
  p1.x === p0.x && p1.y === p0.y,
  `${JSON.stringify(p0)} -> ${JSON.stringify(p1)}`
)
await hold('a', 500)
const p2 = await owner()
check('A walks left', p2.x < p1.x, `${JSON.stringify(p1)} -> ${JSON.stringify(p2)}`)
await hold('s', 500)
const p3 = await owner()
check('S walks down', p3.y > p2.y, `${JSON.stringify(p2)} -> ${JSON.stringify(p3)}`)
await hold('d', 300)
const p4 = await owner()
check('D walks right', p4.x > p3.x, `${JSON.stringify(p3)} -> ${JSON.stringify(p4)}`)
await hold('w', 300)
const p5 = await owner()
check('W walks up', p5.y < p4.y, `${JSON.stringify(p4)} -> ${JSON.stringify(p5)}`)

// Stand just south of the CEO at its desk, facing it, and talk: a menu opens.
await page.evaluate(() => {
  const w = (
    window as unknown as {
      __crewWorld: {
        owner: Record<string, unknown>
        chars: Map<string, { x: number; y: number }>
        wake: () => void
      }
    }
  ).__crewWorld
  const ceo = w.chars.get('ceo')!
  Object.assign(w.owner, {
    x: ceo.x,
    y: ceo.y + 1,
    nx: ceo.x,
    ny: ceo.y + 1,
    progress: 0,
    dir: 'up',
    path: []
  })
  w.wake()
})
await page.waitForTimeout(400)
await page.keyboard.press('z')
const menu = await page
  .waitForSelector('.cam-screen .gb-menu', { timeout: 5000 })
  .then(() => true)
  .catch(() => false)
check('Z opens a menu when facing the CEO', menu)
const selectedIndex = (): Promise<number> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.cam-screen .gb-menu button')].findIndex((b) =>
      b.classList.contains('selected')
    )
  )
// Give a button outside the map the focus, as a click on Comms or the footer would.
await page.evaluate(() => (document.querySelector('.tabs button') as HTMLButtonElement).focus())
const focused = await page.evaluate(() => document.activeElement?.className ?? '')
check(
  'A button outside the map has focus',
  !focused.includes('cam') && focused !== '',
  focused || 'body'
)
const i0 = await selectedIndex()
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const i1 = await selectedIndex()
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(150)
const i2 = await selectedIndex()
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(150)
const i3 = await selectedIndex()
check(
  'Arrows move the menu cursor with focus elsewhere',
  i0 === 0 && i1 === 1 && i2 === 2 && i3 === 1,
  `${i0} ${i1} ${i2} ${i3}`
)
const tabsBefore = await page.evaluate(() => document.querySelector('.tabs button.on')?.textContent)
await page.keyboard.press('Enter')
await page.waitForTimeout(300)
const tabsAfter = await page.evaluate(() => document.querySelector('.tabs button.on')?.textContent)
const stillOpen = !!(await page.$('.cam-screen .gb-menu'))
check(
  'Enter on the focused button presses it, not the menu',
  stillOpen && tabsBefore === tabsAfter,
  `menu open=${stillOpen}, tab ${tabsBefore} -> ${tabsAfter}`
)
await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
await page.keyboard.press('x')
await page.waitForTimeout(300)
check('X closes the menu', !(await page.$('.cam-screen .gb-menu')))
await page.screenshot({ path: resolve(userData, '..', 'keys.png') })
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
