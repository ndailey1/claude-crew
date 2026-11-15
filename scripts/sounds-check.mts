// Game Boy sound effects, without any Claude calls: an approval rings the "!" alert, the map's
// menu ticks on the cursor and blips on a pick, a visit chirps, a finished task plays its
// jingle, walking into a wall bumps, and audio actually runs without a click first. Settings
// switches them off (and remembers it), after which nothing plays. Nothing plays while a busy
// crew is loading. The pending request is faked through the main process like keys-check.
// Throwaway userData, window off-screen.
//   npx electron-vite build && USER_DATA=<scratch> npx tsx scripts/sounds-check.mts
import './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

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

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
type Played = { name: string; state: string }
const played = (): Promise<Played[]> =>
  page.evaluate(() => (window as unknown as { __crewSounds?: Played[] }).__crewSounds ?? [])
const names = async (): Promise<string[]> => (await played()).map((p) => p.name)
// Waits for a sound to be played after `from` sounds had already played.
const heard = async (name: string, from: number, ms = 6000): Promise<boolean> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if ((await names()).slice(from).includes(name)) return true
    await page.waitForTimeout(100)
  }
  return false
}
const count = async (): Promise<number> => (await played()).length
const send = (event: unknown): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0].webContents.send('crew:event', e),
    event
  )
const blur = (): Promise<void> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

const snap = (await page.evaluate(() => window.api.snapshot())) as CrewSnapshot
const managers = snap.agents.filter((a) => a.agent.id !== 'ceo' && a.agent.kind === 'manager')
const [eng, ops] = [managers[0].agent, managers[1].agent]

// ---- Loading is quiet; the switch starts on ----
// A task finishing during the first moments after the window opens makes no sound.
await send({ type: 'agent', agentId: ops.id, agent: { ...ops, status: 'done' } })
await page.waitForTimeout(800)
check(
  'nothing plays while the app is starting',
  (await count()) === 0,
  JSON.stringify(await names())
)
await send({ type: 'agent', agentId: ops.id, agent: ops })
await page.waitForTimeout(2500)
await page.click('button[aria-label="Settings"]')
const box = page.locator('.sound-toggle:not(.map-toggle) input')
check('Settings has a sound switch, on by default', await box.isChecked())
await page.keyboard.press('Escape')
await blur()

// ---- An approval: the alert, then the menu's cursor and pick ----
let mark = await count()
const fake = {
  id: 'fake-write',
  toolName: 'Write',
  input: { file_path: join(eng.workdir, 'notes.md'), content: 'hi\n' },
  canAlwaysAllow: true,
  agentId: eng.id,
  agentName: eng.name
}
await app.evaluate(({ ipcMain }) => {
  for (const channel of ['crew:respond', 'crew:answer']) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => undefined)
  }
})
await send({
  type: 'agent',
  agentId: eng.id,
  agent: { ...eng, status: 'waiting_approval', tool: { name: 'Write', summary: 'notes.md' } }
})
await send({ type: 'permission', agentId: eng.id, request: fake, requests: [fake] })
check('an approval rings the alert', await heard('alert', mark))
await page.waitForFunction(() => document.querySelector('.cam-screen .gb-menu'), null, {
  timeout: 5000
})
await page.mouse.move(5, 5)
await blur()
mark = await count()
await page.keyboard.press('ArrowDown')
check('the menu cursor ticks', await heard('cursor', mark))
mark = await count()
await page.keyboard.press('Enter')
check('picking blips', await heard('select', mark))
const running = (await played()).filter((p) => p.state === 'running').length
check('audio runs without a click first', running > 0, JSON.stringify(await played()))
await send({ type: 'agent', agentId: eng.id, agent: eng })
await send({ type: 'permission', agentId: eng.id, request: null, requests: [] })

// ---- A visit chirps; a finished task jingles ----
mark = await count()
await page.evaluate(
  (to) =>
    (
      window as unknown as { __crewWorld: { visit: (f: string, t: string, w: string) => void } }
    ).__crewWorld.visit('ceo', to, 'delegate'),
  ops.id
)
check('a visit chirps', await heard('talk', mark))
mark = await count()
await send({ type: 'agent', agentId: ops.id, agent: { ...ops, status: 'done' } })
check('a finished task plays its jingle', await heard('done', mark))
mark = await count()
await send({ type: 'agent', agentId: ops.id, agent: { ...ops, status: 'failed' } })
check('a failed task plays the sad tune', await heard('failed', mark))

// ---- Walking into a wall bumps ----
mark = await count()
await blur()
await page.keyboard.press('p')
await page.waitForTimeout(500)
await page.keyboard.down('ArrowUp')
const bumped = await heard('bump', mark, 8000)
await page.keyboard.up('ArrowUp')
check('walking into a wall bumps', bumped)
await page.keyboard.press('p')

// ---- Off in Settings: silence, remembered after a restart of the page ----
await page.click('button[aria-label="Settings"]')
await box.uncheck()
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
mark = await count()
await page.evaluate(
  (to) =>
    (
      window as unknown as { __crewWorld: { visit: (f: string, t: string, w: string) => void } }
    ).__crewWorld.visit('ceo', to, 'delegate'),
  eng.id
)
await send({ type: 'agent', agentId: ops.id, agent: { ...ops, status: 'done' } })
await page.waitForTimeout(2500)
check(
  'switched off, nothing plays',
  (await count()) === mark,
  JSON.stringify((await names()).slice(mark))
)
await page.reload()
await page.waitForSelector('.cam-canvas')
await page.click('button[aria-label="Settings"]')
check(
  'the switch stays off after a reload',
  !(await page.locator('.sound-toggle:not(.map-toggle) input').isChecked())
)

await page.screenshot({ path: resolve(userData, '..', 'sounds-settings.png') })
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
