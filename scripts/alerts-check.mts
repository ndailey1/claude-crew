import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
rmSync(resolve('sandbox/engineer/alerts.txt'), { force: true })
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/alerts-check')
const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${scratch}`],
  env: { ...process.env, CREW_TOUR: 'off' }
})
await app.evaluate(({ Notification }) => {
  const g = globalThis as unknown as { notes: Notification[] }
  g.notes = []
  const show = Notification.prototype.show
  Notification.prototype.show = function (this: Notification) {
    g.notes.push(this)
  }
  void show
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].blur())

// On Auto (the default) the file would be written without a card.
await page.evaluate(() => window.api.updateAgent('engineer', { access: 'default' }))
await page.click('.crew-row:has-text("Engineer")')
await page.fill('.composer textarea', 'Create alerts.txt containing the word ok.')
await page.click('button:has-text("Send task")')
await page.waitForSelector('.approvals-chip.active', { timeout: 60_000 })
console.log('[a1] chip:', (await page.locator('.inbox-chip').innerText()).replace(/\s+/g, ' '))
console.log(
  '[a1] roster activity:',
  await page.locator('.crew-row:has-text("Engineer") .crew-activity').innerText()
)
console.log('[a1] dock badge:', await app.evaluate(({ app }) => app.getBadgeCount()))
const notes = await app.evaluate(() =>
  (globalThis as unknown as { notes: { title: string; body: string }[] }).notes.map(
    (n) => `${n.title} — ${n.body}`
  )
)
console.log('[a2] notifications:', notes)
await page.screenshot({ path: `${shots}/a1-approval.png` })

// Clicking the notification should open the Engineer, even from another agent's chat.
await page.click('.crew-row:has-text("Researcher")')
await app.evaluate(() => {
  const g = globalThis as unknown as { notes: { emit(e: string): void }[] }
  g.notes[g.notes.length - 1].emit('click')
})
await page.waitForTimeout(800)
console.log(
  '[a3] after notification click:',
  await page.locator('.comms-name').innerText(),
  '|',
  (await page.locator('.cam-panel .panel-head').innerText()).replace(/\s+/g, ' ')
)

await page.click('.crew-row:has-text("Researcher")')
await page.click('.inbox-chip')
await page.waitForTimeout(1500)
console.log('[a4] after chip click:', await page.locator('.comms-name').innerText())
const centred = await page.evaluate(() => {
  type W = {
    cam: { cx: number; cy: number }
    chars: Map<string, { x: number; y: number; nx: number; ny: number; progress: number }>
  }
  const w = (window as unknown as { __crewWorld: W }).__crewWorld
  const c = w.chars.get('engineer')!
  const px = (c.x + (c.nx - c.x) * c.progress) * 16 + 8
  const py = (c.y + (c.ny - c.y) * c.progress) * 16 + 4
  return { dx: Math.round(w.cam.cx - px), dy: Math.round(w.cam.cy - py) }
})
console.log('[a5] camera offset from engineer (world px):', centred)
await page.screenshot({ path: `${shots}/a2-centred.png` })

await page.click('.inbox-actions button:text-is("Allow")')
await page
  .locator('.crew-row:has-text("Engineer") .crew-status:has-text("Done")')
  .waitFor({ timeout: 90_000 })
await page.waitForTimeout(800)
console.log(
  '[a6] chip gone:',
  (await page.locator('.approvals-chip.active').count()) === 0,
  '| badge:',
  await app.evaluate(({ app }) => app.getBadgeCount())
)
console.log(
  '[a6] finish notification:',
  await app.evaluate(() =>
    (globalThis as unknown as { notes: { title: string }[] }).notes.map((n) => n.title).at(-1)
  )
)
await app.close()
