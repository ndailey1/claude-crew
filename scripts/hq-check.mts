import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const repo = resolve('sandbox/test-repo')
const git = (...args: string[]): string =>
  execFileSync('git', ['-C', repo, ...args])
    .toString()
    .trim()

rmSync(repo, { recursive: true, force: true })
mkdirSync(repo, { recursive: true })
git('init', '-q', '-b', 'main')
writeFileSync(`${repo}/README.md`, '# Test repo\n')
git('add', '.')
git('-c', 'user.name=Crew Test', '-c', 'user.email=crew@example.com', 'commit', '-qm', 'init')

// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/hq-check')
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${scratch}`
  ]
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')
await page.evaluate(() => window.api.setLayout(null))

const configure = (id: string, patch: object): Promise<unknown> =>
  page.evaluate(
    async ([agentId, p]) => {
      const snap = await window.api.snapshot()
      const settings = snap.agents.find((a) => a.agent.id === agentId)!.settings
      return window.api.updateAgent(agentId as string, { ...settings, ...(p as object) })
    },
    [id, patch] as const
  )

await configure('engineer', {
  repo,
  staff: [
    {
      name: 'Pixel',
      role: 'Reader',
      instructions: 'Read files and report exactly what they contain.',
      model: null,
      readOnly: true
    },
    {
      name: 'Forge',
      role: 'Test writer',
      instructions: 'Write focused tests.',
      model: null,
      readOnly: false
    }
  ]
})
await configure('researcher', { repo })
console.log('[h1] worktrees:\n' + git('worktree', 'list'))

const layout = await page.evaluate(() => window.api.snapshot().then((s) => s.layout))
const office = layout.rooms.find((r) => r.id === 'office-engineer')
console.log(
  '[h2] auto layout:',
  layout.auto,
  'rooms:',
  layout.rooms.length,
  'engineer office:',
  office
)
await page.waitForTimeout(3000)
await page.screenshot({ path: `${shots}/h1-hq.png` })

await page.click('.crew-row:has-text("Engineer")')
await page.fill(
  '.composer textarea',
  'Create hello.txt containing the word hi, then commit it on your current branch with message "add hello". ' +
    'After that, delegate to your subordinate pixel (subagent_type "pixel") to read hello.txt and report its contents. Finish with one line.'
)
await page.click('button:has-text("Send task")')
const said = new Set<string>()
const deadline = Date.now() + 240_000
while (Date.now() < deadline) {
  said.add((await page.locator('.gb-textbox').innerText()).replace(/\s+/g, ' ').trim())
  if (await page.locator('.approval button:has-text("Allow")').count())
    await page.click('.approval button:has-text("Allow")')
  const done = await page
    .locator(
      '.crew-list > div:first-child .crew-row:has-text("Engineer") .crew-status:has-text("Done")'
    )
    .count()
  if (done && !(await page.locator('.comms-panel button:has-text("Stop")').count())) break
  await page.waitForTimeout(400)
}
console.log(
  '[h3] world said:',
  [...said]
    .filter((t) => /PIXEL|FORGE/.test(t))
    .slice(-4)
    .join(' | ')
)
console.log(
  '[h3] engineer reply:',
  (await page.locator('.entry.text .prose').allInnerTexts()).at(-1)
)
await page.waitForTimeout(1500)
// The git line shows with the chat's technical details (Settings, Chat).
await page.click('button[aria-label="Settings"]')
await page
  .locator('.settings label', { hasText: 'Show technical details' })
  .locator('input')
  .check()
await page.keyboard.press('Escape')
console.log(
  '[h4] comms git line:',
  await page
    .locator('.git-line')
    .innerText()
    .catch(() => 'none')
)
console.log('[h4] branch log:', git('log', '--oneline', 'crew/engineer', '-3'))
await page.screenshot({ path: `${shots}/h2-after-task.png` })

// Clean up: drop worktrees, staff and repos so other tests start fresh.
for (const id of ['engineer', 'researcher']) {
  await page
    .evaluate((agentId) => window.api.dropWorktree(agentId), id)
    .catch((e) => console.log('drop failed', String(e)))
  await configure(id, { repo: null, staff: [] })
}
console.log('[h5] worktrees after cleanup:\n' + git('worktree', 'list'))
await page.evaluate(() => window.api.setLayout(null))
await app.close()
