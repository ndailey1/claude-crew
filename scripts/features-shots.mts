// Screenshots of the agent-management UI at 1440×900 @2x, reusing the throwaway userData that
// scripts/features-check.mts leaves behind (so usage, rules and hand-offs are populated).
// One tiny Haiku task is started to show a live approval card, then denied.
//   FEATURES_TMP=/same/scratch npx tsx scripts/features-shots.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const root = process.env.FEATURES_TMP ?? join(tmpdir(), 'crew-features-check')
const userData = join(root, 'userData')
const shots = process.env.SHOTS ?? join(root, 'shots2')
mkdirSync(shots, { recursive: true })

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    `--user-data-dir=${userData}`,
    '--force-device-scale-factor=2'
  ],
  cwd: root
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')
const shot = (name: string): Promise<Buffer> =>
  page.screenshot({ path: join(shots, `${name}.png`) })
const select = (name: string): Promise<void> =>
  page.click(`.crew-list .crew-row:not(.sub):has(.crew-name:text-is("${name}"))`)

// Composer with a one-off hand-off, roster footer total.
await select('PM')
await page.fill('.composer textarea', 'Draft the release notes.')
await page.selectOption('.handoff-pick select', { label: 'Designer' })
await page.fill('.handoff-pick input', 'Turn them into a changelog page')
await shot('a-composer-handoff')
await page.fill('.composer textarea', '')

// Profile: rules, hand-offs.
await select('Researcher')
await page.click('.tabs button:has-text("Profile")')
for (const t of ['Approval rules', 'Hand-offs'])
  await page.click(`.config-card-head:has-text("${t}")`)
await page.locator('.config-card-head:has-text("Approval rules")').scrollIntoViewIfNeeded()
await shot('b-config-budget-rules')
await select('PM')
await page.locator('.config-card-head:has-text("Hand-offs")').scrollIntoViewIfNeeded()
await shot('c-config-handoffs')
await page.click('.tabs button:has-text("Chat")')

// A live approval card with the rule offer open (on Auto, the default, no card would come).
await page.evaluate(() => window.api.updateAgent('designer', { model: 'haiku', access: 'default' }))
await page.evaluate(() =>
  window.api.run(
    'designer',
    'Run the shell command `mkdir -p shots-approval-check` with Bash, then reply with one word.'
  )
)
await select('Designer')
await page.waitForSelector('.approval', { timeout: 120_000 })
await page.click('.approval button:has-text("Always allow…")')
await page.waitForTimeout(300)
await shot('d-approval-rule-offer')
const snap = await page.evaluate(() => window.api.snapshot())
const d = snap.agents.find((a) => a.agent.id === 'designer')!
if (d.permission)
  await page.evaluate((r) => window.api.respond('designer', r, 'deny'), d.permission.id)
await page.waitForFunction(
  async () =>
    !(await window.api.snapshot()).agents.find((a) => a.agent.id === 'designer')!.agent.running,
  undefined,
  { timeout: 120_000, polling: 1000 }
)

// Away on, with the top-bar chip.
await page.click('.away-chip')
await page.waitForTimeout(300)
await shot('e-away-on')
await page.click('.away-chip')
await page.waitForSelector('.digest-modal')
await shot('f-digest-empty')
await page.click('.digest-modal button:has-text("Got it")')

const closed = new Promise((r) => app.once('close', r))
await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
await closed
console.log(`shots in ${shots}`)
