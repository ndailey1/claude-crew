// Keys on the map, without any Claude calls: the arrows and W A S D both walk the Owner;
// Enter and Space talk to whoever is in front of you; a menu takes the arrows and Enter even
// when a button elsewhere has focus. Throwaway userData, window off-screen.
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
const at = (p: Pos): string => `${p.x},${p.y}`

// Start walking from the footer button, so a button outside the map has focus.
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(600)
const p0 = await owner()
await hold('ArrowLeft', 500)
const p1 = await owner()
check('Left arrow walks left', p1.x < p0.x, `${at(p0)} -> ${at(p1)}`)
await hold('ArrowDown', 500)
const p2 = await owner()
check('Down arrow walks down', p2.y > p1.y, `${at(p1)} -> ${at(p2)}`)
await hold('d', 300)
const p3 = await owner()
check('D walks right too', p3.x > p2.x, `${at(p2)} -> ${at(p3)}`)
await hold('ArrowUp', 300)
const p4 = await owner()
check('Up arrow walks up', p4.y < p3.y, `${at(p3)} -> ${at(p4)}`)

// Stand just south of the CEO at its desk, facing it.
const faceCeo = (): Promise<void> =>
  page.evaluate(() => {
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
const menuOpen = (): Promise<boolean> => page.$('.cam-screen .gb-menu').then((el) => !!el)
const selectedIndex = (): Promise<number> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.cam-screen .gb-menu button')].findIndex((b) =>
      b.classList.contains('selected')
    )
  )

await faceCeo()
await page.waitForTimeout(400)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
check('Enter talks to the CEO in front of you', await menuOpen())
await page.keyboard.press('x')
await page.waitForTimeout(400)
check('X closes the menu', !(await menuOpen()))
await page.keyboard.press(' ')
await page.waitForTimeout(400)
check('Space talks too', await menuOpen())
const opened = await owner()

// Give a button outside the map the focus, as a click on a tab or the footer would.
await page.evaluate(() => (document.querySelector('.tabs button') as HTMLButtonElement).focus())
const focused = await page.evaluate(() => document.activeElement?.className ?? '')
check('A button outside the map has focus', focused !== '' && !focused.includes('cam'), focused)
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
check('Arrows did not walk while the menu was open', at(opened) === at(await owner()))
const tabBefore = await page.evaluate(() => document.querySelector('.tabs button.on')?.textContent)
await page.keyboard.press('Enter')
await page.waitForTimeout(400)
const tabAfter = await page.evaluate(() => document.querySelector('.tabs button.on')?.textContent)
const asking = !!(await page.$('.gb-request'))
check(
  'Enter picks the menu item ("Ask for...") with focus elsewhere, not the tab button',
  asking && tabBefore === tabAfter,
  `request form=${asking}, tab ${tabBefore} -> ${tabAfter}`
)
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check('Escape leaves the request form', !(await page.$('.gb-request')))
await page.screenshot({ path: resolve(userData, '..', 'keys.png') })
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
