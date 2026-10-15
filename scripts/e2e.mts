import { _electron as electron, type Page } from 'playwright'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
rmSync(resolve('sandbox/engineer'), { recursive: true, force: true })

const app = await electron.launch({ args: [resolve('out/main/index.js')] })
const page = await app.firstWindow()
await page.setViewportSize({ width: 1200, height: 800 })
await page.waitForSelector('.agent-card')
await page.screenshot({ path: `${shots}/1-idle.png` })

async function runTask(page: Page, prompt: string, decide: string, tag: string): Promise<void> {
  const before = await page.locator('.entry.result').count()
  await page.fill('.composer textarea', prompt)
  await page.click('button:has-text("Send task")')
  let shotTaken = false
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    if (
      (await page.locator('.entry.result').count()) > before &&
      (await page.locator('button:has-text("Send task")').count())
    )
      break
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
}

await runTask(
  page,
  'Create notes.md with a 3-item checklist for launching a product, then show me the directory listing.',
  '.gb-menu button:text-is("YES")',
  '2'
)
await runTask(page, 'Now delete notes.md using rm.', '.approval button:text-is("Deny")', '3')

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

const texts = await page.locator('.entry.text .prose').allInnerTexts()
console.log('[final agent text]', texts.at(-1))
await app.close()
