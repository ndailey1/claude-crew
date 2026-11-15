// Two agents on one repo get overlapping tasks; the board should flag the conflict to both.
// Runs against a throwaway userData so the real crew is untouched. Uses two tiny Haiku tasks.
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const root = process.env.BOARD_TMP ?? join(tmpdir(), 'crew-board-check')
const userData = join(root, 'userData')
const repo = join(root, 'repo')
const shots = process.env.SHOTS ?? resolve('sandbox/shots')
rmSync(root, { recursive: true, force: true })
mkdirSync(repo, { recursive: true })
writeFileSync(join(repo, 'notes.md'), '# Notes\n')
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args]).toString()
git('init', '-q', '-b', 'main')
git('add', '.')
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.comms-agent')

const ids = ['engineer', 'ops']
await page.evaluate(
  async ({ ids, repo }) => {
    for (const id of ids)
      await window.api.updateAgent(id, { repo, access: 'acceptEdits', model: 'haiku' })
  },
  { ids, repo }
)
const task = (name: string): string =>
  `Tiny coordination test. Claim notes.md on the crew board, then append the line "${name} was here" ` +
  'to notes.md, then release your claim. Do nothing else and reply in one short sentence.'
await page.evaluate(
  ({ ids, tasks }) => Promise.all(ids.map((id, i) => window.api.run(id, tasks[i]))),
  { ids, tasks: [task('Engineer'), task('Ops')] }
)

let shot = false
const deadline = Date.now() + 240_000
while (Date.now() < deadline) {
  const snap = await page.evaluate(() => window.api.snapshot())
  for (const a of snap.agents)
    if (a.permission)
      await page.evaluate((a) => window.api.respond(a.agent.id, a.permission!.id, 'allow'), a)
  if (!shot && (await page.locator('.approvals-chip:has-text("conflict")').count())) {
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${shots}/board-conflict.png` })
    console.log(
      '[chip]',
      (await page.locator('.approvals-chip:has-text("conflict")').innerText()).replace(/\s+/g, ' ')
    )
    console.log(
      '[textbox]',
      (await page.locator('.gb-textbox').first().innerText()).replace(/\s+/g, ' ')
    )
    shot = true
  }
  if (snap.agents.filter((a) => ids.includes(a.agent.id)).every((a) => !a.agent.running)) break
  await page.waitForTimeout(500)
}

const snap = await page.evaluate(() => window.api.snapshot())
for (const a of snap.agents.filter((a) => ids.includes(a.agent.id))) {
  console.log(`\n== ${a.agent.name} (${a.agent.status})`)
  for (const e of a.log) {
    if (e.kind === 'tool_use') console.log(`  tool ${e.name}: ${e.summary.slice(0, 100)}`)
    else if (e.kind === 'tool_result' && /Heads up|Claimed|Released/.test(e.text))
      console.log(`  result: ${e.text.replace(/\n/g, ' | ')}`)
    else if (e.kind === 'board') console.log(`  BOARD NOTE: ${e.text}`)
    else if (e.kind === 'result') console.log(`  done: ${e.result.text.slice(0, 200)}`)
    else if (e.kind === 'error') console.log(`  error: ${e.text}`)
  }
}
console.log(
  '\nconflicts:',
  snap.board.conflicts.map((c) => c.text)
)
await page.click('.tabs button:has-text("Board")')
await page.waitForTimeout(500)
await page.screenshot({ path: `${shots}/board-tab.png` })
await app.close()
