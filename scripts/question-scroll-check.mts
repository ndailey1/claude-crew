// A long request in Comms (here the CEO asking four questions at once) scrolls inside its card:
// on the map it offers SEE QUESTIONS (opens the card) and SKIP, not YES/NO;
// its Send answers button is in sight without scrolling (pinned to the card's bottom), the
// mouse wheel over the card still reaches every question, the chat above keeps some
// room, at the usual window size and at the smallest one. The question is faked through the
// main process (no agent runs). Throwaway userData, window off-screen.
//   npx electron-vite build && USER_DATA=<scratch> npx tsx scripts/question-scroll-check.mts
import { samePath } from './test-env.mts'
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
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow, ipcMain }) => {
  BrowserWindow.getAllWindows()[0].setPosition(-6000, -6000)
  const g = globalThis as unknown as { __sent: string[] }
  g.__sent = []
  for (const channel of ['crew:respond', 'crew:answer']) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => {
      g.__sent.push(channel)
    })
  }
})
const page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const option = (label: string): { label: string; description: string } => ({
  label,
  description: `${label}: a longer line describing this choice in a sentence`
})
const questions = ['Focus', 'Output', 'Audience', 'Timing'].map((header) => ({
  header,
  question: `What about the ${header.toLowerCase()} of this project?`,
  multiSelect: false,
  options: ['One', 'Two', 'Three', 'Four'].map(option)
}))
const request = {
  id: 'fake-question',
  toolName: 'AskUserQuestion',
  input: { questions },
  canAlwaysAllow: false,
  agentId: 'ceo',
  agentName: 'CEO'
}

for (const [w, h] of [
  [1440, 900],
  [1180, 680]
]) {
  await page.setViewportSize({ width: w, height: h })
  await app.evaluate(
    ({ BrowserWindow }, request) =>
      BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
        type: 'permission',
        agentId: 'ceo',
        request,
        requests: [request]
      }),
    request
  )
  await page.click('.crew-row:has-text("CEO")')
  await page.waitForSelector('.approval.question')
  await page.waitForTimeout(400)
  const box = await page.locator('.approval.question').boundingBox()
  const feed = await page.locator('.comms-panel .feed').boundingBox()
  const panel = await page.locator('.comms-panel').boundingBox()
  check(
    `${w}x${h}: the card stays inside the panel`,
    !!box && !!panel && box.y + box.height <= panel.y + panel.height + 1,
    `card ends ${Math.round((box?.y ?? 0) + (box?.height ?? 0))}, panel ends ${Math.round((panel?.y ?? 0) + (panel?.height ?? 0))}`
  )
  check(
    `${w}x${h}: the chat above keeps room`,
    (feed?.height ?? 0) >= 60,
    `${Math.round(feed?.height ?? 0)}px`
  )
  const send = page.locator('.approval.question button.primary')
  // The answer buttons are pinned to the card's bottom edge: in sight before any scrolling.
  const pinned = await send.boundingBox()
  check(
    `${w}x${h}: Send answers shows without scrolling`,
    !!pinned &&
      !!box &&
      pinned.y >= box.y - 1 &&
      pinned.y + pinned.height <= box.y + box.height + 1,
    pinned ? `button ${Math.round(pinned.y)}–${Math.round(pinned.y + pinned.height)}` : 'no button'
  )
  // Scroll with the mouse wheel over the card, like a person would.
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400)
  await page.waitForTimeout(300)
  const sendBox = await send.boundingBox()
  check(
    `${w}x${h}: the mouse wheel reaches Send answers`,
    !!sendBox &&
      !!box &&
      !!panel &&
      sendBox.y >= box.y - 1 &&
      sendBox.y + sendBox.height <= Math.min(box.y + box.height, panel.y + panel.height) + 1,
    sendBox ? `button at ${Math.round(sendBox.y)}` : 'no button'
  )
  await page.screenshot({ path: resolve(userData, '..', `question-scroll-${w}.png`) })
}

// ---- On the map: several questions offer SEE QUESTIONS / SKIP, never YES / NO ----
await page.setViewportSize({ width: 1440, height: 900 })
await page
  .click('.tabs button:text-is("Config")')
  .catch(() => page.click('button:text-is("Config")'))
await page.waitForTimeout(300)
const menu = (await page.textContent('.cam-screen .gb-menu'))?.trim()
check(
  'the map offers SEE QUESTIONS and SKIP for several questions',
  menu === 'SEE QUESTIONSSKIP',
  menu
)
await page.mouse.move(5, 5)
await page.click('.cam-screen .gb-menu button:text-is("SEE QUESTIONS")')
await page.waitForTimeout(400)
const tab = (await page.textContent('button.on:is(:text-is("Comms"), :text-is("Config"))'))?.trim()
const sent = await app.evaluate(() => (globalThis as unknown as { __sent: string[] }).__sent)
check(
  'SEE QUESTIONS opens the Comms card without answering',
  tab === 'Comms' && !sent.length,
  `tab ${tab}, sent ${sent.join(',')}`
)

await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
