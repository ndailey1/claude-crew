import { _electron as electron, type Page } from 'playwright'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
rmSync(resolve('sandbox/engineer'), { recursive: true, force: true })

const app = await electron.launch({ args: [resolve('out/main/index.js')] })
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')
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
await page.waitForSelector('.approval, .tool-pending', { timeout: 60_000 })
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
await page.mouse.click(box.x + spot[0] * box.width, box.y + spot[1] * box.height)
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

const texts = await page.locator('.entry.text .prose').allInnerTexts()
console.log('[final agent text]', texts.at(-1))
await app.close()
