// Hiring on request with real agents (costs a little): the switch is turned on in a throwaway
// data folder, Engineer calls request_hire for a QA manager, the CEO approves with hire, and the
// new manager must appear with its own worktree and crew/<id> branch, no spend limits,
// a line in the Hires list, and go again with Remove. Everything is stopped once the hire exists.
//   npx electron-vite build && HIRING_TMP=<scratch> npx tsx scripts/hiring-live.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const tmp = process.env.HIRING_TMP
if (!tmp) throw new Error('Set HIRING_TMP to a scratch folder; refusing to use the real crew')
const userData = join(tmp, 'userData')
const dir = join(tmp, 'project')
rmSync(tmp, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
mkdirSync(dir, { recursive: true })
const sh = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
sh(dir, 'init', '-q', '-b', 'main')
sh(dir, 'config', 'user.email', 'check@example.invalid')
sh(dir, 'config', 'user.name', 'Check')
writeFileSync(join(dir, 'README.md'), '# Hiring check\n')
sh(dir, 'add', 'README.md')
sh(dir, 'commit', '-q', '-m', 'Start the project')
const repo = sh(dir, 'rev-parse', '--show-toplevel')
// A hired project, so the new manager joins its repo.
writeFileSync(
  join(userData, 'runtime.json'),
  JSON.stringify({
    project: {
      name: 'Hiring check',
      dir: repo,
      idea: 'A test',
      git: true,
      stage: 'hired',
      plan: null
    }
  })
)

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), userData)) {
  await app.close()
  throw new Error('userData is not the scratch folder; refusing to touch the real crew')
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const spent = (s: CrewSnapshot): string =>
  s.agents.map((a) => `${a.agent.name} $${a.usage.total.costUsd.toFixed(3)}`).join(', ')
// Approves whatever anyone asks for while we wait.
async function waitFor<T>(what: string, probe: () => Promise<T>, ms: number): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    for (const a of (await snap()).agents)
      for (const p of a.permissions)
        await page.evaluate(([id, rid]) => window.api.respond(id, rid, 'allow'), [a.agent.id, p.id])
    const v = await probe()
    if (v) return v
    await page.waitForTimeout(1000)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}

// ---- Off by default, then on ----
check('hiring is off to begin with', (await snap()).hiring.enabled === false)
await page.evaluate(() => window.api.hiring.set({ enabled: true }))
check('the switch turns it on', (await snap()).hiring.enabled === true)

// The Owner tells the CEO in advance what to decide (the CEO would otherwise rightly decline:
// other managers are idle).
await page.evaluate(() =>
  window.api.run(
    'ceo',
    'Owner decision: hiring a QA manager is approved. When Engineer asks you to hire "QA" ' +
      '(request_hire), approve it with the hire tool. Do not hand the new manager any task. ' +
      'Reply "ok" now.',
    'low'
  )
)
await waitFor(
  'the CEO to acknowledge',
  async () =>
    (await snap()).agents.find((a) => a.agent.id === 'ceo')?.agent.running ? null : true,
  60_000
)
// ---- Engineer asks ----
await page.evaluate(() =>
  window.api.run(
    'engineer',
    'Call the request_hire tool exactly once and then stop: name "QA", role "Tests the app", ' +
      'team "engineering", purpose "Find out why step 8 of scripts/e2e.mts fails and keep ' +
      'reviewing the app", why "The e2e test fails at step 8 (the CEO walk-through) and nobody ' +
      'is free to investigate it or to keep reviewing the app over time." Then say what the ' +
      'tool answered, in one line. Do nothing else.',
    'low'
  )
)
const requested = await waitFor(
  'the request to reach the CEO',
  async () => {
    const h = (await snap()).hiring
    return h.requests.length || h.hires.length ? h : null
  },
  120_000
)
check('Engineer’s request_hire was recorded', !!requested)

// ---- The CEO decides (it was woken by the request) ----
const decided = await waitFor(
  'the CEO to decide',
  async () => ((await snap()).hiring.hires.length ? (await snap()).hiring : null),
  240_000
)
const rec = decided?.hires[0]
check('the CEO made a decision', !!rec, rec ? `${rec.status}: ${rec.reason}` : '')
check('it was approved', rec?.status === 'hired')

// Stop everyone (the CEO may start handing the new manager a task).
for (let i = 0; i < 8; i++) {
  for (const a of (await snap()).agents)
    if (a.agent.running || a.agent.queued) {
      await page.evaluate((id) => window.api.clearQueue(id), a.agent.id)
      await page.evaluate((id) => window.api.stop(id), a.agent.id)
    }
  await page.waitForTimeout(1500)
  if ((await snap()).agents.every((a) => !a.agent.running && !a.agent.queued)) break
}

const s = await snap()
const qa = s.agents.find((a) => a.agent.id === rec?.agentId)
check('the new manager is on the roster', !!qa && qa.agent.name === 'QA', qa?.agent.name ?? '')
if (qa && rec) {
  check(
    'it has its own worktree of the repo',
    qa.settings.repo === repo && qa.agent.workdir !== repo && existsSync(qa.agent.workdir),
    qa.agent.workdir
  )
  const branch = sh(qa.agent.workdir, 'rev-parse', '--abbrev-ref', 'HEAD')
  check(`it is on branch crew/${qa.agent.id}`, branch === `crew/${qa.agent.id}`, branch)
  check(
    'it has no turn or spend limits',
    qa.policy.caps.taskTurns === null &&
      qa.policy.caps.taskUsd === null &&
      qa.policy.caps.dayUsd === null,
    JSON.stringify(qa.policy.caps)
  )
  check(
    'the log says who asked and why',
    rec.by === 'Engineer' && rec.why.length > 10 && rec.reason.length > 0,
    `${rec.by}: ${rec.why}`
  )
  check(
    'it counts as one of the hires',
    s.hiring.hires.filter((h) => h.status === 'hired').length === 1
  )

  // ---- The Hires list ----
  await page.click('.tabs button:has-text("Board")')
  await page.waitForSelector('.hires')
  const text = (await page.locator('.hires').innerText()).replace(/\s+/g, ' ')
  check(
    'the Hires list shows QA, who asked and the CEO’s reason',
    text.includes('QA') && text.includes('Asked by Engineer') && text.includes('CEO:'),
    text.slice(0, 200)
  )
  check(
    'it shows a Remove button and no cost',
    !text.includes('$') && (await page.locator('.hires button:text-is("Remove")').count()) === 1
  )

  // ---- Remove ----
  await page.click('.hires button:text-is("Remove")')
  const gone = await waitFor(
    'QA to be removed',
    async () => ((await snap()).agents.every((a) => a.agent.id !== qa.agent.id) ? true : null),
    30_000
  )
  const after = await snap()
  check('Remove takes the manager off the roster', !!gone)
  check('the Hires list marks it removed', after.hiring.hires[0]?.status === 'removed')
  check(
    'its worktree and branch are kept',
    existsSync(qa.agent.workdir) && sh(repo, 'branch', '--list', `crew/${qa.agent.id}`).length > 0
  )
  check(
    'a place is free again',
    after.hiring.hires.filter((h) => h.status === 'hired').length === 0
  )
}
console.log(`  spent: ${spent(await snap())}`)
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
