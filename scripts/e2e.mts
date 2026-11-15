import { samePath } from './test-env.mts'
import { _electron as electron, type Page } from 'playwright'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
rmSync(resolve('sandbox/engineer'), { recursive: true, force: true })

// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/e2e')
const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${scratch}`],
  env: { ...process.env, CREW_TOUR: 'off' }
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')
// The app opens on the CEO, whose button says "Send"; the tasks below are for the Engineer.
await page.click('.crew-row:has-text("Engineer")')
await page.waitForSelector('button:has-text("Send task")')
await page.screenshot({ path: `${shots}/1-idle.png` })

async function runTask(page: Page, prompt: string, decide: string, tag: string): Promise<string[]> {
  const before = await page.locator('.entry.result').count()
  await page.fill('.composer textarea', prompt)
  await page.click('button:has-text("Send task")')
  let shotTaken = false
  const said = new Set<string>()
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    if (
      (await page.locator('.entry.result').count()) > before &&
      (await page.locator('button:has-text("Send task")').count())
    )
      break
    said.add((await page.locator('.gb-textbox').innerText()).replace(/\s+/g, ' ').trim())
    if (await page.locator('.approval').isVisible()) {
      if (!shotTaken) {
        await page.screenshot({ path: `${shots}/${tag}-approval.png` })
        shotTaken = true
      }
      console.log(
        `[${tag}] approval: ${await page.locator('.approval-head').innerText()} -> ${decide}`
      )
      await page.click(decide)
    }
    await page.waitForTimeout(300)
  }
  console.log(`[${tag}] status: ${await page.locator('.status-pill').innerText()}`)
  console.log(`[${tag}] result: ${await page.locator('.entry.result').last().innerText()}`)
  await page.screenshot({ path: `${shots}/${tag}-done.png` })
  return [...said]
}

await runTask(
  page,
  'Create notes.md with a 3-item checklist for launching a product, then show me the directory listing.',
  '.gb-menu button:text-is("YES")',
  '2'
)
await runTask(page, 'Now delete notes.md using rm.', '.approval button:text-is("Deny")', '3')

const subSaid = await runTask(
  page,
  'Use the Explore subagent to find what files exist in this directory and report back in one line.',
  '.gb-menu button:text-is("YES")',
  '5'
)
console.log('[5] world said:', subSaid.filter((t) => /joined|clocked|EXPLORER/.test(t)).join(' | '))

await page.fill('.composer textarea', 'Run `sleep 30` in bash, then say hi.')
await page.click('button:has-text("Send task")')
await page.waitForSelector('.comms-panel button:has-text("Stop")', { timeout: 60_000 })
await page.waitForTimeout(3000)
if (await page.locator('.approval').isVisible())
  await page.click('.approval button:text-is("Allow")')
await page.waitForTimeout(2000)
await page.click('button:has-text("Stop")')
await page.waitForSelector('button:has-text("Send task")', { timeout: 30_000 })
console.log(
  '[4] after stop:',
  await page.locator('.status-pill').innerText(),
  '|',
  await page.locator('.entry').last().innerText()
)
await page.screenshot({ path: `${shots}/4-stopped.png` })

console.log('[world] textbox:', await page.locator('.gb-textbox').innerText())

// Clicking a character in the office selects that agent
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(2500)
const canvas = page.locator('.cam-canvas')
const box = (await canvas.boundingBox())!
const spot = await page.evaluate(() => {
  const w0 = (window as unknown as { __crewWorld: { setTalking(id: string): void } }).__crewWorld
  w0.setTalking('researcher')
  const w = (
    window as unknown as {
      __crewWorld: { characterAt(x: number, y: number): { id: string } | null }
    }
  ).__crewWorld
  for (let y = 0; y < 1; y += 0.01)
    for (let x = 0; x < 1; x += 0.005) if (w.characterAt(x, y)?.id === 'researcher') return [x, y]
  return null
})
if (!spot) throw new Error('Researcher not found on the map')
const clickX = box.x + spot[0] * box.width
const clickY = box.y + spot[1] * box.height
console.log(
  '[6] element under click:',
  await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y)
      return el ? `${el.tagName}.${el.className}` : 'none'
    },
    [clickX, clickY]
  )
)
await page.mouse.click(clickX, clickY)
console.log('[6] clicked character -> comms shows:', await page.locator('.comms-name').innerText())

// Two agents working at the same time
await page.click('.crew-row:has-text("Engineer")')
await page.fill('.composer textarea', 'Reply with just the word: go')
await page.click('button:has-text("Send task")')
await page.click('.crew-row:has-text("Researcher")')
await page.fill('.composer textarea', 'Reply with just the word: ready')
await page.click('button:has-text("Send task")')
await page.waitForTimeout(1500)
console.log(
  '[7] crew chip while both run:',
  await page.locator('.topbar .chip').first().innerText()
)
await page
  .locator('.crew-row:has-text("Researcher") .crew-status:has-text("Done")')
  .waitFor({ timeout: 120_000 })
await page
  .locator('.crew-row:has-text("Engineer") .crew-status:has-text("Done")')
  .waitFor({ timeout: 120_000 })
console.log(
  '[7] researcher said:',
  (await page.locator('.entry.text .prose').allInnerTexts()).at(-1)
)
await page.screenshot({ path: `${shots}/7-two-agents.png` })

// ---- Play as the CEO: walk up to the Engineer and talk ----
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(800)
const faceAgent = async (id: string): Promise<void> => {
  await page.evaluate((agentId) => {
    type Pos = { x: number; y: number; nx: number; ny: number }
    const w = (
      window as unknown as {
        __crewWorld: { chars: Map<string, Pos>; ceo: Pos; setTalking(id: string): void }
      }
    ).__crewWorld
    const agent = w.chars.get(agentId)!
    w.setTalking(agentId)
    Object.assign(agent, { x: agent.nx, y: agent.ny, progress: 0, path: [] })
    Object.assign(w.owner, {
      x: agent.nx - 1,
      y: agent.ny,
      nx: agent.nx - 1,
      ny: agent.ny,
      progress: 0,
      dir: 'right',
      path: []
    })
  }, id)
  await page.waitForTimeout(200)
  await page.keyboard.press('z')
  await page.waitForSelector('.gb-menu')
}
const textbox = async (): Promise<string> =>
  (await page.locator('.gb-textbox').innerText()).replace(/\s+/g, ' ').trim()

await faceAgent('engineer')
console.log('[8] greeting:', await textbox())
await page.keyboard.press('Enter') // Status?
await page.waitForTimeout(2500)
console.log('[8] status:', await textbox())
for (
  let i = 0;
  i < 6 &&
  (await page.locator('.gb-menu').count()) === 0 &&
  (await page.locator('.gb-more').count());
  i++
) {
  await page.keyboard.press('z')
  await page.waitForTimeout(400)
}

await faceAgent('engineer')
await page.keyboard.press('ArrowDown')
await page.keyboard.press('Enter') // Request...
await page.fill('.gb-request input', 'Reply with just the word: alpha')
await page.keyboard.press('Enter')
await page.waitForTimeout(1500)
console.log('[9] request reply:', await textbox())
// While it works, queue a second request from the comms panel.
await page.click('.crew-row:has-text("Engineer")')
await page.fill('.composer textarea', 'Reply with just the word: beta')
await page.click('button:has-text("Queue")')
await page.waitForTimeout(500)
console.log('[9] comms header:', await page.locator('.comms-panel .live').innerText())
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('.entry.text .prose')].some((e) =>
      /beta/i.test(e.textContent ?? '')
    ),
  null,
  { timeout: 180_000 }
)
console.log(
  '[9] both ran in order:',
  (await page.locator('.entry.text .prose').allInnerTexts()).slice(-2)
)
const tasksBefore = await page.locator('.entry.task').count()

// ---- Daily briefing ----
await page.keyboard.press('p') // back to watch mode
await page.click('.tabs button:has-text("Briefing")')
await page.click('button:has-text("Start briefing")')
await page.waitForTimeout(3000)
await page.screenshot({ path: `${shots}/10-briefing-running.png` })
await page.waitForFunction(
  () =>
    document.querySelectorAll('.briefing-update.done').length ===
    document.querySelectorAll('.briefing-update').length,
  null,
  { timeout: 300_000 }
)
for (const u of await page.locator('.briefing-update').allInnerTexts())
  console.log('[10] briefing:', u.replace(/\s+/g, ' ').slice(0, 160))
await page.screenshot({ path: `${shots}/10-briefing-done.png` })
await page.click('.tabs button:has-text("Comms")')
await page.click('.crew-row:has-text("Engineer")')
console.log(
  '[10] engineer feed unchanged by briefing:',
  (await page.locator('.entry.task').count()) === tasksBefore
)

const texts = await page.locator('.entry.text .prose').allInnerTexts()
console.log('[final agent text]', texts.at(-1))
await app.close()
