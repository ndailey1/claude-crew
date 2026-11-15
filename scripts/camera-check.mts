import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${userData}`
  ]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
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
  localStorage.setItem('crew.view', 'map')
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
type Cam = { cx: number; cy: number; z: number }
const cam = (): Promise<Cam> =>
  page.evaluate(() => ({ ...(window as unknown as { __crewWorld: { cam: Cam } }).__crewWorld.cam }))
const header = (): Promise<string> => page.locator('.cam-panel .panel-head').innerText()
await page.waitForTimeout(2500)

await page.click('.crew-row:has-text("Researcher")')
await page.waitForTimeout(2000)
console.log(
  '[k1] header:',
  (await header()).replace(/\s+/g, ' '),
  '| comms:',
  await page.locator('.comms-name').innerText()
)
const before = await cam()
const box = (await page.locator('.cam-canvas').boundingBox())!
await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
await page.mouse.wheel(0, -400)
await page.waitForTimeout(1500)
console.log('[k2] follow zoom:', before.z.toFixed(2), '->', (await cam()).z.toFixed(2))
await page.screenshot({ path: `${shots}/k1-follow.png` })

await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(1500)
const mapCam = await cam()
await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25)
await page.mouse.wheel(0, -500)
await page.waitForTimeout(300)
const zoomed = await cam()
console.log(
  '[k3] header:',
  (await header()).replace(/\s+/g, ' '),
  '| map z',
  mapCam.z.toFixed(2),
  '-> free z',
  zoomed.z.toFixed(2),
  'center moved toward pointer:',
  zoomed.cx < mapCam.cx && zoomed.cy < mapCam.cy
)
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
await page.mouse.down()
await page.mouse.move(box.x + box.width * 0.5 + 120, box.y + box.height * 0.5 + 60, { steps: 8 })
await page.mouse.up()
const panned = await cam()
console.log(
  '[k4] pan moved camera:',
  (zoomed.cx - panned.cx).toFixed(1),
  (zoomed.cy - panned.cy).toFixed(1)
)
await page.screenshot({ path: `${shots}/k2-free.png` })
await app.close()
