// The Comms feed and approvals in plain words: one tiny Haiku task (on your Claude plan) for the
// tour's Web Designer, on a throwaway crew. Screenshots an approval (Comms, map YES/NO, inbox)
// and the finished feed, with and without "Show details", at 1440×900.
// userData, the demo folder and the shots all live under FEED_TMP.
//   npx electron-vite build && FEED_TMP=/some/scratch npx tsx scripts/feed-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = process.env.FEED_TMP
if (!root) throw new Error('Set FEED_TMP to a scratch folder; refusing to use the real crew')
const userData = join(root, 'userData')
const demoBase = join(root, 'demo')
const cwd = join(root, 'cwd')
const shots = process.env.SHOTS ?? join(root, 'shots')
for (const dir of [userData, demoBase, cwd, shots]) rmSync(dir, { recursive: true, force: true })
for (const dir of [cwd, shots]) mkdirSync(dir, { recursive: true })

const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd,
  env: { ...process.env, CREW_TOUR: 'off', CREW_DEMO_DIR: demoBase }
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0]?.setPosition(-6000, -6000)
)
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')

const demo = await page.evaluate(() => window.api.tour.prepareDemo())
writeFileSync(join(demo.dir, 'notes.md'), '# Notes\nMake a tiny page that says hi.\n')
await page.evaluate(
  (id) =>
    window.api.updateAgent(id, {
      model: 'haiku',
      access: 'default',
      blockedTools: [],
      instructions: 'Follow the steps exactly and keep every answer short.'
    }),
  demo.agentId
)
await page.click(`[data-agent="${demo.agentId}"]`)
const task =
  'Feed test, keep it tiny. 1) Claim index.html on the crew board. 2) Read notes.md. ' +
  '3) Create index.html containing just <h1>Hi</h1>. 4) Run the command `ls`. ' +
  '5) Post a one-sentence update to the crew board. 6) Release your claim. ' +
  'Then reply in one short sentence.'
await page.evaluate(({ id, task }) => window.api.run(id, task, 'low'), {
  id: demo.agentId,
  task
})

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
// The map's text box types its line out; wait until it stops changing.
async function mapLine(): Promise<string> {
  let last = ''
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500)
    const now = oneLine(await page.locator('.gb-textbox').first().innerText())
    if (now === last && now) break
    last = now
  }
  return last
}
const toBottom = (): Promise<void> =>
  page.locator('.feed').evaluate((el) => void (el.scrollTop = el.scrollHeight))
const seen = new Set<string>()
const deadline = Date.now() + 240_000
while (Date.now() < deadline) {
  const snap = await page.evaluate(() => window.api.snapshot())
  const me = snap.agents.find((a) => a.agent.id === demo.agentId)!
  const p = me.permission
  if (p) {
    if (!seen.has(p.toolName)) {
      await page.waitForSelector('.approval')
      await toBottom()
      const map = await mapLine()
      await page.screenshot({ path: `${shots}/approval-${p.toolName}-1440x900.png` })
      console.log(
        `[approval ${p.toolName}]`,
        oneLine(await page.locator('.approval-head').innerText())
      )
      console.log('[map]', map)
      console.log(
        '[roster]',
        oneLine(await page.locator(`[data-agent="${demo.agentId}"]`).innerText())
      )
      if (!seen.size) {
        await page.click('.inbox-chip')
        await page.waitForSelector('.inbox-list')
        await page.screenshot({ path: `${shots}/inbox-1440x900.png` })
        console.log('[inbox]', oneLine(await page.locator('.inbox-item').first().innerText()))
        await page.keyboard.press('Escape')
        await page.click('.comms-name')
      }
      seen.add(p.toolName)
    }
    await page.evaluate((p) => window.api.respond(p.agentId, p.id, 'allow'), p)
  } else if (!me.agent.running && me.log.some((e) => e.kind === 'result')) break
  await page.waitForTimeout(400)
}

await page.waitForTimeout(1500)
await toBottom()
await page.waitForTimeout(300)
await page.screenshot({ path: `${shots}/feed-1440x900.png` })
const plain = await page.locator('.feed').innerText()
console.log('\n[feed]\n' + plain)
// Settings, Chat: the switch for the technical side of the chat.
const showDetails = async (on: boolean): Promise<void> => {
  await page.click('button[aria-label="Settings"]')
  await page
    .locator('.settings label', { hasText: 'Show technical details' })
    .locator('input')
    .setChecked(on)
  await page.keyboard.press('Escape')
}
await showDetails(true)
await toBottom()
await page.waitForTimeout(300)
await page.screenshot({ path: `${shots}/feed-details-1440x900.png` })
console.log('\n[feed, details]\n' + (await page.locator('.feed').innerText()))
await showDetails(false)
console.log('\n[usage]', oneLine(await page.locator('.usage-line').innerText()))
const raw = /mcp__|\{"/.exec(plain)
console.log(
  raw ? `\nFAIL: raw tool text in the feed: ${raw[0]}` : '\nOK: no raw tool names in the feed'
)
await app.close()
if (raw) process.exit(1)
