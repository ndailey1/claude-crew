// Weather on the map, without any Claude calls. First the rule (src/renderer/src/world/
// ambience.ts): which weather goes with the plan's allowance. Then the app, read through the
// map's debug hook: the map stays in daylight at any hour, the weather follows what Claude
// reports about the plan, and the switch in Settings turns it off and is remembered.
// Usage: AMBIENCE_TMP=<scratch dir> npx tsx scripts/ambience-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { weatherFor } from '../src/renderer/src/world/ambience'

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

// ---- 1. The rule ----
check(
  'weather follows the plan: clear, cloudy when nearly used up, rain when used up',
  [undefined, 'allowed', 'allowed_warning', 'rejected'].map(weatherFor).join() ===
    'clear,clear,cloudy,rain'
)

// ---- 2. The app ----
const tmp = process.env.AMBIENCE_TMP
if (!tmp) throw new Error('Set AMBIENCE_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'ambience-check')
const userData = join(root, 'userData')
const shots = process.env.SHOTS ?? join(root, 'shots')
rmSync(root, { recursive: true, force: true })
for (const dir of [userData, shots]) mkdirSync(dir, { recursive: true })

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: root
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1200)
type Engine = {
  ambience: { weather: string; on: boolean }
  setAmbience(weather: string, on?: boolean): void
}
const ambience = (): Promise<Engine['ambience']> =>
  page.evaluate(() => (window as unknown as { __crewWorld: Engine }).__crewWorld.ambience)
// Sets the weather, lets a frame be drawn, and reads how bright the map is.
const brightness = async (weather: string, on = true): Promise<number> => {
  await page.evaluate(
    ([w, o]) =>
      (window as unknown as { __crewWorld: Engine }).__crewWorld.setAmbience(
        w as string,
        o as boolean
      ),
    [weather, on] as const
  )
  await page.waitForTimeout(250)
  return page.evaluate(() => {
    const canvas = document.querySelector('.cam-canvas') as HTMLCanvasElement
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let sum = 0
    for (let i = 0; i < data.length; i += 16) sum += data[i] + data[i + 1] + data[i + 2]
    return sum / (data.length / 16)
  })
}
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)

const real = await ambience()
check(
  'the weather is clear before Claude has said anything about the plan',
  real.weather === 'clear' && real.on,
  real
)
const noon = await brightness('clear')
await page.screenshot({ path: join(shots, 'clear.png') })
const cloudy = await brightness('cloudy')
const rain = await brightness('rain')
await page.screenshot({ path: join(shots, 'rain.png') })
check('clouds dim the day a little, rain a little more', cloudy < noon && rain < cloudy, {
  noon: Math.round(noon),
  cloudy: Math.round(cloudy),
  rain: Math.round(rain)
})

// The weather follows what Claude reports about the plan.
const limit = (status: string): Promise<void> =>
  send({ agentId: 'ceo', type: 'rate_limit', rateLimit: { status, utilization: 0.9 } })
await limit('allowed_warning')
await page.waitForFunction(
  () => (window as unknown as { __crewWorld: Engine }).__crewWorld.ambience.weather === 'cloudy'
)
check('nearly used up: clouds', true)
await limit('rejected')
await page.waitForFunction(
  () => (window as unknown as { __crewWorld: Engine }).__crewWorld.ambience.weather === 'rain'
)
check('used up: rain', true)
await limit('allowed')
await page.waitForFunction(
  () => (window as unknown as { __crewWorld: Engine }).__crewWorld.ambience.weather === 'clear'
)
check('fine again: clear', true)

// The switch in Settings.
await page.getByRole('button', { name: 'Settings' }).click()
const toggle = page.locator('label', { hasText: 'Weather on the map' }).locator('input')
check('the switch starts on', await toggle.isChecked())
await toggle.uncheck()
await page.waitForFunction(
  () => !(window as unknown as { __crewWorld: Engine }).__crewWorld.ambience.on
)
await page.keyboard.press('Escape')
const offRain = await brightness('rain', false)
check('switched off, rain looks like a clear day', Math.abs(offRain - noon) / noon < 0.01, {
  noon: Math.round(noon),
  offRain: Math.round(offRain)
})
await page.reload()
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1200)
check('the switch is remembered', !(await ambience()).on)
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
console.log(`Screenshots: ${shots}`)
process.exit(failed ? 1 : 0)
