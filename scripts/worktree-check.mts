// Hiring a team into a git project gives every manager their own worktree and crew/<id> branch.
// The project and its plan are seeded straight into runtime.json (no planning chat with the
// CEO), then the Hire card's action runs for real; one manager is given a task that creates a
// file with the Write tool and another with Bash, which must land in that manager's worktree
// and be recorded on the board (edit and branch). The CEO's first-steps turn is stopped at once.
// Throwaway userData and project folder, window off-screen.
//   npx electron-vite build && WORKTREE_TMP=<scratch> npx tsx scripts/worktree-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

const tmp = process.env.WORKTREE_TMP
if (!tmp) throw new Error('Set WORKTREE_TMP to a scratch folder; refusing to use the real crew')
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
writeFileSync(join(dir, 'README.md'), '# Worktree check\n')
sh(dir, 'add', 'README.md')
sh(dir, 'commit', '-q', '-m', 'Start the project')
const repo = sh(dir, 'rev-parse', '--show-toplevel')
writeFileSync(
  join(userData, 'runtime.json'),
  JSON.stringify({
    project: {
      name: 'Worktree check',
      dir: repo,
      idea: 'A test project',
      git: true,
      stage: 'planning',
      plan: {
        summary: 'Two people make two small files.',
        managers: [
          { name: 'Tester', team: 'engineering', role: 'Makes files', purpose: 'Makes files.' },
          { name: 'Helper', team: 'engineering', role: 'Helps', purpose: 'Helps out.' }
        ]
      }
    }
  })
)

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

// ---- Hire ----
check('the seeded project is waiting to be hired', (await snap()).project?.stage === 'planning')
await page.evaluate(() => window.api.project.hire())
const s = await snap()
const found = ['Tester', 'Helper'].map((n) => s.agents.find((a) => a.agent.name === n))
const mine = found.map((f) => f?.agent)
check('both managers were hired', mine.every(Boolean))
const [tester, helper] = mine as NonNullable<(typeof mine)[number]>[]
check(
  'each manager has a worktree of the project, not the project folder',
  found.every(
    (f) => f?.settings.repo === repo && f.agent.workdir !== repo && existsSync(f.agent.workdir)
  ),
  mine.map((a) => a?.workdir).join(' | ')
)
check('the worktrees are different folders', tester.workdir !== helper.workdir)
for (const a of [tester, helper]) {
  const branch = sh(a.workdir, 'rev-parse', '--abbrev-ref', 'HEAD')
  check(`${a.name} is on branch crew/${a.id}`, branch === `crew/${a.id}`, branch)
  check(`${a.name}'s worktree has PLAN.md`, existsSync(join(a.workdir, 'PLAN.md')))
}
check('the project folder stays on main', sh(repo, 'rev-parse', '--abbrev-ref', 'HEAD') === 'main')
check(
  'the instructions name the manager’s own branch',
  found[0]!.settings.instructions.includes(`crew/${tester.id}`)
)

// The CEO starts on first steps as soon as the team is hired; stop it (and anything it started).
for (let i = 0; i < 8; i++) {
  for (const a of (await snap()).agents)
    if (a.agent.running || a.agent.queued) {
      await page.evaluate((id) => window.api.clearQueue(id), a.agent.id)
      await page.evaluate((id) => window.api.stop(id), a.agent.id)
    }
  await page.waitForTimeout(1500)
  if ((await snap()).agents.every((a) => !a.agent.running && !a.agent.queued)) break
}

// ---- A task for Tester ----
await page.evaluate(
  (id) =>
    window.api.run(
      id,
      'Do exactly two things and nothing else, no commits: first create a.txt containing the ' +
        'word alpha using the Write tool; then run this with the Bash tool: printf beta > b.txt. ' +
        'Then say done.',
      'low'
    ),
  tester.id
)
const end = Date.now() + 180_000
let finished = false
let approvals = 0
while (Date.now() < end) {
  const t = (await snap()).agents.find((a) => a.agent.id === tester.id)!
  for (const p of t.permissions) {
    approvals++
    await page.evaluate(([id, rid]) => window.api.respond(id, rid, 'allow'), [tester.id, p.id] as [
      string,
      string
    ])
  }
  if (!t.agent.running && !t.agent.queued && t.log.some((e) => e.kind === 'result')) {
    finished = true
    break
  }
  await page.waitForTimeout(1000)
}
check('Tester finished the task', finished, `${approvals} approval(s) answered`)

const read = (p: string): string => (existsSync(p) ? readFileSync(p, 'utf8') : '<missing>')
check(
  'a.txt (Write) is in Tester’s worktree',
  read(join(tester.workdir, 'a.txt')).includes('alpha')
)
check('b.txt (Bash) is in Tester’s worktree', read(join(tester.workdir, 'b.txt')).includes('beta'))
check(
  'neither file is in the project folder or Helper’s worktree',
  [repo, helper.workdir].every(
    (d) => !existsSync(join(d, 'a.txt')) && !existsSync(join(d, 'b.txt'))
  )
)
const porcelain = sh(tester.workdir, 'status', '--porcelain')
check(
  'git sees both as new in Tester’s worktree',
  /a\.txt/.test(porcelain) && /b\.txt/.test(porcelain),
  porcelain.replace(/\n/g, ' ; ')
)

// ---- The board ----
const board = (await snap()).board
const paths = board.touches.filter((t) => t.agentId === tester.id).map((t) => t.path)
check('the board recorded the Write edit (a.txt)', paths.includes('a.txt'), paths.join(','))
check('the board recorded the Bash edit (b.txt)', paths.includes('b.txt'), paths.join(','))
check(
  'no stray paths were recorded (only a.txt and b.txt)',
  paths.every((p) => p === 'a.txt' || p === 'b.txt'),
  paths.join(',')
)
check('Helper has no edits on the board', !board.touches.some((t) => t.agentId === helper.id))
check(
  'the board has Tester on crew/' + tester.id,
  board.branches[tester.id] === `crew/${tester.id}`,
  JSON.stringify(board.branches)
)
check(
  'Helper, who has not run, is not on the board yet',
  !(helper.id in board.branches),
  JSON.stringify(board.branches)
)
check(
  'no false conflicts were raised',
  board.conflicts.length === 0,
  board.conflicts.map((c) => c.text).join(' | ')
)

await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
