// End-to-end check of the agent-management features: restart keeps sessions and queues,
// "Always allow" saves a rule, rules auto-allow, away mode denies and the digest lists it,
// budget caps stop tasks, hand-offs queue (and a loop is cut off), review & land, orphan cleanup.
// Runs against a throwaway userData and git repo; live tasks are tiny and use Haiku.
//   npx electron-vite build && FEATURES_TMP=/some/scratch npx tsx scripts/features-check.mts
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import type { AgentSnapshot, CrewSnapshot, LogEntry } from '../src/shared/types'

const root = process.env.FEATURES_TMP ?? join(tmpdir(), 'crew-features-check')
const userData = join(root, 'userData')
// A file of the crew on screen (every crew has its own folder; see src/main/crews.ts).
const crewFile = (name: string): string =>
  join(
    userData,
    'crews',
    JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active,
    name
  )
const repo = join(root, 'repo')
const shots = process.env.SHOTS ?? join(root, 'shots')
const ghStub = join(root, 'gh-stub.sh')
const mainJs = resolve('out/main/index.js')
const MODEL = 'haiku'
// Comma-separated phases to skip, e.g. SKIP=restart (to save plan usage on a re-run).
const skip = new Set((process.env.SKIP ?? '').split(','))

rmSync(root, { recursive: true, force: true })
mkdirSync(repo, { recursive: true })
mkdirSync(shots, { recursive: true })
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args])
    .toString()
    .trim()
writeFileSync(join(repo, 'README.md'), '# Throwaway\n\nline one\n')
git(repo, 'init', '-q', '-b', 'main')
git(repo, 'config', 'user.name', 'Crew Check')
git(repo, 'config', 'user.email', 'check@example.invalid')
git(repo, 'add', '.')
git(repo, 'commit', '-qm', 'init')
writeFileSync(
  ghStub,
  '#!/bin/sh\necho "gh stub called with: $*"\necho "https://example.invalid/pull/1"\n'
)
chmodSync(ghStub, 0o755)

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [mainJs, `--user-data-dir=${userData}`, '--force-device-scale-factor=2'],
    cwd: root,
    env: { ...process.env, CREW_GH: ghStub, CREW_TOUR: 'off' }
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (actual !== userData) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.comms-agent')
}

async function quit(): Promise<void> {
  const closed = new Promise((r) => app.once('close', r))
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
  await closed
}

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot> =>
  (await snap()).agents.find((a) => a.agent.id === id)!
const shot = (name: string): Promise<Buffer> =>
  page.screenshot({ path: join(shots, `${name}.png`) })
const lastResult = (log: LogEntry[]): Extract<LogEntry, { kind: 'result' }> | undefined =>
  [...log].reverse().find((e): e is Extract<LogEntry, { kind: 'result' }> => e.kind === 'result')

async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 180_000
): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await page.waitForTimeout(500)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}

// Waits until the agents are idle with nothing queued; unexpected approval requests are denied.
async function settle(ids: string[], ms = 240_000): Promise<void> {
  await waitFor(
    `${ids.join(', ')} to finish`,
    async () => {
      const s = await snap()
      for (const a of s.agents.filter((x) => ids.includes(x.agent.id)))
        for (const p of a.permissions) {
          console.log(`  (denying unexpected request: ${a.agent.name} ${p.toolName})`)
          await page.evaluate(({ id, req }) => window.api.respond(id, req, 'deny'), {
            id: a.agent.id,
            req: p.id
          })
        }
      return s.agents
        .filter((x) => ids.includes(x.agent.id))
        .every((x) => !x.agent.running && (x.agent.queued === 0 || x.agent.paused))
    },
    ms
  )
}

const run = (id: string, prompt: string): Promise<number> =>
  page.evaluate(({ id, prompt }) => window.api.run(id, prompt), { id, prompt })
const policy = (id: string, patch: Record<string, unknown>): Promise<void> =>
  page.evaluate(({ id, patch }) => window.api.setPolicy(id, patch), { id, patch })
const select = (name: string): Promise<void> =>
  page.click(`.crew-list .crew-row:not(.sub):has(.crew-name:text-is("${name}"))`)

await launch()
for (const id of ['engineer', 'ops', 'researcher', 'product', 'designer'])
  await page.evaluate(({ id, m }) => window.api.updateAgent(id, { model: m }), { id, m: MODEL })

// ---------- 1. Restart keeps the session, the running task and the queue ----------
if (!skip.has('restart')) {
  console.log('\n# Restart')
  await run('engineer', 'Remember the codeword PINEAPPLE-7 for later. Reply with just OK.')
  await settle(['engineer'])
  let eng = await agentOf('engineer')
  const session1 = eng.agent.sessionId
  check('first task ran and has a session', !!session1 && lastResult(eng.log)?.result.ok === true)
  check(
    'usage tallied from the result',
    eng.usage.today.costUsd > 0 && eng.usage.today.tasks === 1 && !!eng.usage.lastTask,
    `today $${eng.usage.today.costUsd.toFixed(4)}, ${eng.usage.today.inputTokens + eng.usage.today.cacheReadTokens + eng.usage.today.cacheWriteTokens} in-tokens`
  )
  await policy('engineer', { rules: [{ tool: 'Bash', match: 'sleep' }] })
  await run('engineer', 'Run the shell command `sleep 12` with Bash, then reply with just DONE.')
  await run(
    'engineer',
    'What was the codeword I asked you to remember earlier? Reply with just the codeword.'
  )
  await waitFor('the sleep to start', async () => {
    const a = await agentOf('engineer')
    return a.log.some((e) => e.kind === 'tool_use' && e.summary.includes('sleep 12'))
  })
  check('second task queued behind the first', (await agentOf('engineer')).agent.queued === 1)
  await quit()
  const stored = JSON.parse(readFileSync(crewFile('sessions.json'), 'utf8'))
  check(
    'quitting saved the running task and the queue',
    !!stored.engineer?.current &&
      stored.engineer.queue.length === 1 &&
      stored.engineer.sessionId === session1
  )

  await launch()
  eng = await agentOf('engineer')
  check('session id survives the restart', eng.agent.sessionId === session1)
  check(
    'chat log survives the restart',
    eng.log.some((e) => e.kind === 'text')
  )
  check(
    'queue comes back paused with the interrupted task first',
    eng.agent.paused === 'Paused after the app restarted' && eng.agent.queued === 2,
    `paused=${eng.agent.paused} queued=${eng.agent.queued}`
  )
  await select('Engineer')
  await page.waitForTimeout(400)
  await shot('1-restart-paused-queue')
  await page.click('.queue-notice button:has-text("Resume")')
  await settle(['engineer'])
  eng = await agentOf('engineer')
  const tasks = eng.log.filter((e) => e.kind === 'task')
  check(
    'interrupted task resumed',
    tasks.some((t) => t.kind === 'task' && t.text.includes('(Resumed after a restart.)'))
  )
  const answer = lastResult(eng.log)?.result.text ?? ''
  check('resumed session remembers the codeword', /PINEAPPLE-7/.test(answer), answer.slice(0, 80))
  check('still the same session', eng.agent.sessionId === session1)
}

// ---------- 2. "Always allow…" saves a rule ----------
console.log('\n# Always allow saves a rule')
await run(
  'ops',
  // (Claude Code auto-approves read-only commands like echo, so use one that asks.)
  'Run the shell command `touch crew-approval.txt` with Bash, then reply with one word: done.'
)
const asked = await waitFor('an approval request', async () => (await agentOf('ops')).permission)
let ops = await agentOf('ops')
check(
  'snapshot lists pending requests',
  ops.permissions.length >= 1 && ops.permissions[0].id === ops.permission?.id
)
check(
  'request suggests a rule',
  asked?.suggestedRule?.tool === 'Bash' && asked.suggestedRule.match === 'touch',
  JSON.stringify(asked?.suggestedRule)
)
await select('Ops')
await page.click('.approval button:has-text("Always allow…")')
await page.waitForSelector('.rule-offer input')
await shot('2-always-allow-rule-offer')
await page.click('.rule-offer button:has-text("Allow & save rule")')
await settle(['ops'])
ops = await agentOf('ops')
check(
  'rule saved for the agent',
  ops.policy.rules.some((r) => r.tool === 'Bash' && r.match === 'touch'),
  JSON.stringify(ops.policy.rules)
)
check(
  'feed notes the saved rule',
  ops.log.some((e) => e.kind === 'permission' && e.by?.startsWith('saved rule'))
)

// ---------- 3. Away mode: rules still allow, the rest is denied, then the digest ----------
console.log('\n# Away mode')
await page.click('.away-chip')
await waitFor('away mode on', async () => (await snap()).away.on)
check('away toggle turns away mode on', (await snap()).away.on)
await run(
  'ops',
  'First run the shell command `touch away-rule-check.txt` with Bash. Then create a file named ' +
    'away-test.txt containing the word hi using the Write tool. Reply with one short sentence.'
)
await settle(['ops'])
ops = await agentOf('ops')
const since = ops.log.findLastIndex((e) => e.kind === 'task')
const recent = ops.log.slice(since)
check(
  'standing rule auto-allows while away',
  recent.some((e) => e.kind === 'permission' && e.decision === 'allow' && e.by?.startsWith('rule:'))
)
check(
  'unmatched request denied while away',
  recent.some((e) => e.kind === 'permission' && e.decision === 'deny' && e.by === 'Owner away')
)
check('task still finished', lastResult(ops.log)?.result.ok === true)
await select('Ops')
await page.waitForTimeout(300)
await shot('3-away-on')
const persisted = JSON.parse(readFileSync(crewFile('runtime.json'), 'utf8'))
check('away toggle persisted', persisted.away?.on === true)
await page.click('.away-chip')
await page.waitForSelector('.digest-modal')
const away = (await snap()).away
const denied = away.digest?.items.find((i) => i.kind === 'denied')
check(
  'digest lists the denied request and the finished task',
  !!denied && !!away.digest?.items.some((i) => i.kind === 'task'),
  away.digest?.items.map((i) => i.kind).join(', ')
)
await shot('4-away-digest')
await page.click('.digest-modal button:has-text("Approve now")')
await waitFor('the approved step to queue', async () =>
  (await snap()).away.digest?.items.some((i) => i.kind === 'denied' && i.approved)
)
check('Approve now marks it queued', true)
await page.click('.digest-modal button:has-text("Got it")')
await settle(['ops'])
ops = await agentOf('ops')
const approvedTask = ops.log.findLastIndex((e) => e.kind === 'task' && e.from?.startsWith('Owner'))
check('approved step re-queued as a task', approvedTask >= 0)
check(
  'the approved action ran without asking again',
  ops.log
    .slice(approvedTask)
    .some((e) => e.kind === 'permission' && e.by === 'approved after away mode'),
  existsSync(join(root, 'sandbox/ops/away-test.txt')) ? 'file written' : 'file not found'
)
check('digest dismissed', (await snap()).away.digest === null)

// ---------- 4. Budget caps ----------
console.log('\n# Budget caps')
await policy('researcher', {
  caps: { taskTurns: 1, taskUsd: null, dayUsd: null },
  rules: [{ tool: 'Bash', match: 'echo' }]
})
await run(
  'researcher',
  'Run `echo one` with Bash, then run `echo two` with Bash in a separate call, then reply DONE.'
)
await settle(['researcher'])
let res = await agentOf('researcher')
check(
  'turn cap stops the task',
  /^Stopped: reached the limit of 1 turn /.test(lastResult(res.log)?.result.text ?? ''),
  lastResult(res.log)?.result.text
)
check(
  'budget stop noted in the feed',
  res.log.some((e) => e.kind === 'error' && e.text.startsWith('Budget stop:'))
)
await policy('researcher', { caps: { taskTurns: null, taskUsd: 0.001, dayUsd: null } })
await run('researcher', 'Run `echo three` with Bash, then reply DONE.')
await settle(['researcher'])
res = await agentOf('researcher')
check(
  '$ per task cap stops the task',
  /budget for one task/.test(lastResult(res.log)?.result.text ?? ''),
  lastResult(res.log)?.result.text
)
await policy('researcher', { caps: { taskTurns: null, taskUsd: null, dayUsd: 0.0001 } })
const before = (await agentOf('researcher')).log.length
await run('researcher', 'Reply with just OK.')
await page.waitForTimeout(800)
res = await agentOf('researcher')
check(
  'daily cap refuses the next task and pauses the queue',
  res.agent.paused === 'Daily budget reached' &&
    res.agent.queued === 1 &&
    !res.log.slice(before).some((e) => e.kind === 'task'),
  `paused=${res.agent.paused} queued=${res.agent.queued}`
)
await select('Researcher')
await page.waitForTimeout(300)
await shot('5-budget-stop')
await page.evaluate(() => window.api.clearQueue('researcher'))

// ---------- 5. Hand-offs: one-off from the composer, standing rules, loop cut-off ----------
console.log('\n# Hand-offs')
await policy('product', {
  handoffs: [{ to: 'designer', instruction: 'Reply with just the word PONG.' }]
})
await policy('designer', {
  handoffs: [{ to: 'product', instruction: 'Reply with just the word PING.' }]
})
await select('PM')
await page.fill('.composer textarea', 'Reply with just the word PING.')
await page.selectOption('.handoff-pick select', { label: 'Designer' })
await page.fill('.handoff-pick input', 'Reply with just the word PONG.')
await shot('6-handoff-picker')
await page.click('.composer button[type=submit]')
await settle(['product', 'designer'], 360_000)
const s5 = await snap()
const events = [...s5.handoffs].reverse()
console.log(
  events
    .map((e) => `  ${e.fromName} → ${e.toName} [${e.status}] step ${e.depth}: ${e.note}`)
    .join('\n')
)
check(
  'first hand-off is the one-off from the composer',
  events[0]?.standing === false && events[0]?.to === 'designer'
)
check(
  'standing hand-offs queued the chain',
  events.filter((e) => e.status === 'queued').length === 3
)
check(
  'loop stopped after 3 hand-offs',
  events.at(-1)?.status === 'skipped' && /Chain stopped/.test(events.at(-1)?.note ?? '')
)
const des = s5.agents.find((a) => a.agent.id === 'designer')!
check(
  'target got the source summary as a task',
  des.log.some((e) => e.kind === 'task' && e.from === 'Hand-off from PM' && /PING/.test(e.text))
)
await page.click('.tabs button:has-text("Board")')
await page.waitForTimeout(400)
await shot('7-board-handoffs')
await page.click('.tabs button:has-text("Comms")')

// ---------- 6. Review & land, orphan cleanup (no model calls) ----------
console.log('\n# Review & land')
const lander = await page.evaluate(() =>
  window.api.addAgent({ name: 'Lander', role: 'Release', team: 'engineering', instructions: '' })
)
await page.evaluate(({ id, repo }) => window.api.updateAgent(id, { repo }), { id: lander, repo })
const wt = (await agentOf(lander)).agent.workdir
writeFileSync(join(wt, 'README.md'), '# Throwaway\n\nline one\nline two from lander\n')
writeFileSync(join(wt, 'hello.txt'), 'hello\n')
const info = await page.evaluate((id) => window.api.review(id), lander)
check(
  'review lists changed and new files',
  info.files.some((f) => f.path === 'README.md' && !f.committed) &&
    info.files.some((f) => f.path === 'hello.txt' && f.status === '??'),
  info.files.map((f) => `${f.status} ${f.path}`).join(', ')
)
check(
  'review diff shows the changes',
  info.diff.includes('+line two from lander') && info.diff.includes('+hello')
)
await select('Lander')
await page.click('.comms-actions button:has-text("Review")')
await page.waitForSelector('.review-diff')
await shot('8-review-diff')
await page.fill('.review-actions input', 'Add hello and a README line')
await page.click('.review-actions button:has-text("Save a checkpoint")')
await page.waitForSelector('.review-output')
check(
  'commit works',
  git(wt, 'log', '-1', '--format=%s') === 'Add hello and a README line' &&
    !git(wt, 'status', '--porcelain')
)
// Base moves on without conflict: rebase succeeds.
writeFileSync(join(repo, 'other.txt'), 'base change\n')
git(repo, 'add', '.')
git(repo, 'commit', '-qm', 'base moves on')
let out = await page.evaluate((id) => window.api.rebase(id), lander)
check(
  'rebase onto base works',
  out.ok && git(wt, 'rev-list', '--count', 'HEAD..main') === '0',
  out.output.split('\n')[0]
)
// A conflicting base change: rebase is aborted and the branch left as it was.
const headBefore = git(wt, 'rev-parse', 'HEAD')
writeFileSync(join(repo, 'README.md'), '# Throwaway\n\nline one\nconflicting line on main\n')
git(repo, 'commit', '-qam', 'conflict on main')
out = await page.evaluate((id) => window.api.rebase(id), lander)
check(
  'conflicting rebase is aborted cleanly',
  !out.ok &&
    /aborted/.test(out.output) &&
    git(wt, 'rev-parse', 'HEAD') === headBefore &&
    !existsSync(join(git(wt, 'rev-parse', '--git-dir'), 'rebase-merge')),
  out.output.split('\n')[0]
)
await page.click('.review-modal button:has-text("↻")')
await page.click('.review-actions button:has-text("Publish for review…")')
await page.fill('.review-pr input', 'Land hello')
await page.click('.review-pr button:has-text("Publish")')
await page.waitForSelector('.review-output')
const prOut = await page.locator('.review-output').innerText()
check(
  'PR runs gh pr create (stubbed) and shows its output',
  /gh stub called with: pr create --base main --title Land hello/.test(prOut),
  prOut.replace(/\s+/g, ' ').slice(0, 120)
)
await shot('9-review-pr')

console.log('\n# Orphans')
const temp = await page.evaluate(() =>
  window.api.addAgent({ name: 'Temp', role: 'Temp', team: 'ops', instructions: '' })
)
await page.evaluate(({ id, repo }) => window.api.updateAgent(id, { repo }), { id: temp, repo })
const tempWt = (await agentOf(temp)).agent.workdir
await page.evaluate((id) => window.api.updateAgent(id, { repo: null }), temp)
writeFileSync(join(tempWt, 'scratch.txt'), 'uncommitted\n')
let orphans = await page.evaluate(() => window.api.orphans())
const wtOrphan = orphans.find((o) => o.kind === 'worktree' && o.path?.endsWith(`/${temp}`))
check(
  'unused worktree listed as orphan',
  !!wtOrphan && wtOrphan.dirty,
  orphans.map((o) => `${o.kind}:${o.branch ?? o.path}`).join(', ')
)
check('worktrees in use are not listed', !orphans.some((o) => o.path?.endsWith(`/${lander}`)))
// The Cleanup tab only shows once there is something to clean: re-check first.
await page.click('.review-modal button:has-text("↻")')
await page.click('.review-modal .tabs button:has-text("Cleanup")')
await page.waitForSelector('.orphan-row')
await shot('10-cleanup')
const refused = await page
  .evaluate((id) => window.api.removeOrphan(id), wtOrphan!.id)
  .then(() => 'removed')
  .catch((e) => String(e))
check(
  'remove refuses a worktree with uncommitted changes',
  /uncommitted/.test(refused) && existsSync(tempWt),
  refused.slice(-80)
)
rmSync(join(tempWt, 'scratch.txt'))
out = await page.evaluate((id) => window.api.removeOrphan(id), wtOrphan!.id)
check('clean orphan worktree removed', out.ok && !existsSync(tempWt), out.output)
orphans = await page.evaluate(() => window.api.orphans())
const br = orphans.find((o) => o.kind === 'branch' && o.branch === `crew/${temp}`)
check('its branch is then listed', !!br, br?.note)
out = await page.evaluate((id) => window.api.removeOrphan(id), br!.id)
check('merged branch deleted', out.ok && !git(repo, 'branch', '--list', `crew/${temp}`), out.output)
await page.keyboard.press('Escape')

// ---------- Config screenshots ----------
await select('Ops')
await page.click('.tabs button:has-text("Config")')
for (const t of ['Budget', 'Approval rules', 'Hand-offs'])
  await page.click(`.config-card-head:has-text("${t}")`)
await page.waitForTimeout(300)
await shot('11-config-policy')
await select('PM')
await page.waitForTimeout(300)
await page.locator('.config-card-head:has-text("Hand-offs")').scrollIntoViewIfNeeded()
await shot('12-config-handoffs')

const totals = (await snap()).agents.map(
  (a) => `${a.agent.name} $${a.usage.today.costUsd.toFixed(3)}`
)
console.log(`\nSpend today (SDK estimate): ${totals.join(', ')}`)
await quit()
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
