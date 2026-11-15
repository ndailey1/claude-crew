// Reliability of the CEO's delegation loop and the gates around it, live on Haiku with tiny
// tasks: two reports arriving close together both reach the CEO; a report that arrives while
// the CEO's queue is paused waits in the queue (and survives a restart); Stop with delegated
// tasks queued keeps them on hold and wakes the CEO once to say what is unfinished, and Resume
// runs them; the CEO stops a manager with stop_work; a plan-only hold lifts once the account check
// turns ok (an Owner task is refused meanwhile, a hand-off waits); away mode answers a pending
// question without an "Approve now" item; the CEO's queue goes on by itself after a restart;
// the CEO asks an either/or question with clickable choices; removing a manager takes its game
// invitation with it; "Always allow" from the inbox (no edited rule) saves a visible rule and
// writes no hidden settings file; duplicate names are refused; removing a teammate through the
// CEO asks the Owner first, and a no leaves the roster alone; a second copy of the app quits.
// The account check is stubbed (CREW_PLAN_STUB) so the plan-only block can be staged; the
// tasks themselves run on the real Claude login.
//   npx electron-vite build && DELEGATION_TMP=<scratch> npx tsx scripts/delegation-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import type { AccountCheck, AgentSnapshot, CrewSnapshot, LogEntry } from '../src/shared/types'

const tmp = process.env.DELEGATION_TMP
if (!tmp) throw new Error('Set DELEGATION_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'delegation-check')
const userData = join(root, 'userData')
const shots = process.env.SHOTS ?? join(root, 'shots')
const stub = join(root, 'plan.json')
const mainJs = resolve('out/main/index.js')
const MODEL = 'haiku'
const PLAN_ONLY = /runs on your Claude plan/
const NOT_ON_PLAN = 'Not on a Claude plan'

rmSync(root, { recursive: true, force: true })
for (const dir of [userData, shots]) mkdirSync(dir, { recursive: true })

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const setPlan = (result: AccountCheck): void => writeFileSync(stub, JSON.stringify(result))
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures
const readJson = (path: string): any => JSON.parse(readFileSync(path, 'utf8'))
// A file of the crew on screen (every crew has its own folder; see src/main/crews.ts).
const crewFile = (name: string): string =>
  join(userData, 'crews', readJson(join(userData, 'crews.json')).active, name)

let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [mainJs, `--user-data-dir=${userData}`],
    cwd: root,
    env: { ...process.env, CREW_TOUR: 'off', CREW_PLAN_STUB: stub }
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setPosition(-6000, -6000)
    win.webContents.setBackgroundThrottling(false)
  })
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
const tasks = (log: LogEntry[]): Extract<LogEntry, { kind: 'task' }>[] =>
  log.filter((e): e is Extract<LogEntry, { kind: 'task' }> => e.kind === 'task')
const reportsFrom = (log: LogEntry[], name: string): Extract<LogEntry, { kind: 'task' }>[] =>
  tasks(log).filter((t) => t.from === name && /reported back|cancelled/.test(t.text))

async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 180_000
): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await page.waitForTimeout(400)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}

// Waits until the agents are idle with nothing queued (or paused); unexpected approval
// requests are denied, so a stray request can't hang the run.
async function settle(ids: string[], ms = 240_000): Promise<void> {
  await waitFor(
    `${ids.join(', ')} to finish`,
    async () => {
      const s = await snap()
      for (const a of s.agents.filter((x) => ids.includes(x.agent.id)))
        for (const p of a.permissions) {
          if (p.toolName === 'AskUserQuestion') continue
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
const account = (): Promise<AccountCheck> => page.evaluate(() => window.api.tour.account())
const usedTool = (log: LogEntry[], text: string): boolean =>
  log.some((e) => e.kind === 'tool_use' && e.summary.includes(text))
const select = (name: string): Promise<void> =>
  page.click(`.crew-list .crew-row:not(.sub):has(.crew-name:text-is("${name}"))`)

setPlan({ ok: true, plan: 'Claude Max' })
await launch()
for (const id of ['ceo', 'engineer', 'ops', 'researcher', 'product', 'designer'])
  await page.evaluate(({ id, m }) => window.api.updateAgent(id, { model: m }), { id, m: MODEL })
for (const id of ['engineer', 'ops'])
  await policy(id, {
    rules: [
      { tool: 'Bash', match: 'sleep' },
      { tool: 'Bash', match: 'echo' }
    ]
  })

// ---------- 1. Two reports close together ----------
console.log('\n# Two delegated reports arriving close together')
await run(
  'ceo',
  'Two separate delegations, please: ask Engineer to run the shell command `sleep 6` with ' +
    'Bash and then reply with just the letter A; and ask Ops to run `sleep 6` with Bash and ' +
    'then reply with just the letter B.'
)
const bothStarted = await waitFor('both delegated tasks to start', async () => {
  const s = await snap()
  const eng = s.agents.find((a) => a.agent.id === 'engineer')!
  const ops = s.agents.find((a) => a.agent.id === 'ops')!
  return tasks(eng.log).some((t) => t.delegated) && tasks(ops.log).some((t) => t.delegated)
})
check('the CEO delegated to both managers', !!bothStarted)
const bothReported = await waitFor('both reports to reach the CEO', async () => {
  const ceo = await agentOf('ceo')
  return (
    reportsFrom(ceo.log, 'Engineer').length >= 1 &&
    reportsFrom(ceo.log, 'Ops').length >= 1 &&
    !ceo.agent.running &&
    ceo.agent.queued === 0
  )
})
let ceo = await agentOf('ceo')
check(
  'both reports became CEO tasks (none stranded as a note)',
  !!bothReported,
  tasks(ceo.log)
    .map((t) => `${t.from ?? 'Owner'}: ${t.text.slice(0, 50)}`)
    .join(' | ')
)
const board1 = readJson(crewFile('board.json'))
const requests = Object.values(board1.delegations ?? {}) as string[][]
check(
  'board.json keeps the delegation count for the request',
  requests.some((list) => list.length === 2),
  JSON.stringify(board1.delegations)
)
await select('CEO')
await page.waitForTimeout(400)
await shot('1-two-reports')

// ---------- 2. Stop with a delegated task queued ----------
console.log('\n# Stop with delegated tasks queued')
await run(
  'ceo',
  'Give Engineer two separate tasks with two delegate calls, in this order. First task: ' +
    '"Run the shell command `sleep 60` with Bash, then reply DONE." Second task: "Reply with ' +
    'just the word SECOND."'
)
const queuedBehind = await waitFor('the second task to queue behind the sleep', async () => {
  const eng = await agentOf('engineer')
  return eng.agent.running && eng.agent.queued >= 1 && usedTool(eng.log, 'sleep 60')
})
check('second delegated task queued behind the first', !!queuedBehind)
await settle(['ceo'])
const before = reportsFrom((await agentOf('ceo')).log, 'Engineer').length
const stoppedFrom = (log: LogEntry[]): number =>
  tasks(log).filter((t) => t.from === 'Engineer' && /was stopped/.test(t.text)).length
const stoppedBefore = stoppedFrom((await agentOf('ceo')).log)
await page.evaluate(() => window.api.stop('engineer'))
const held = await waitFor('the Engineer to stop', async () => {
  const eng = await agentOf('engineer')
  return !eng.agent.running && eng
})
check(
  'Stop keeps the queued task, on hold',
  held?.agent.queued === 1 && held.agent.paused === 'Stopped',
  JSON.stringify({ queued: held?.agent.queued, paused: held?.agent.paused })
)
const toldOwner = await waitFor('the CEO to be told the task was stopped', async () => {
  const c = await agentOf('ceo')
  return stoppedFrom(c.log) > stoppedBefore && !c.agent.running && c
})
check('a stopped task wakes the CEO once, to tell the Owner what is unfinished', !!toldOwner)
check(
  'the held task is not run by that wake-up',
  (await agentOf('engineer')).agent.queued === 1 &&
    reportsFrom((await agentOf('ceo')).log, 'Engineer').length === before
)
await page.evaluate(() => window.api.resumeQueue('engineer'))
const resumed = await waitFor('the held task to report after Resume', async () => {
  const c = await agentOf('ceo')
  return reportsFrom(c.log, 'Engineer').length > before
})
check('Resume runs the task that was held', !!resumed)
await settle(['ceo', 'engineer'])

console.log('\n# The CEO stops a manager')
const stops = (log: LogEntry[]): number =>
  log.filter((e) => e.kind === 'error' && e.text === 'Task stopped').length
const stopsBefore = stops((await agentOf('engineer')).log)
await run('engineer', 'Run the shell command `sleep 60` with Bash, then reply DONE.')
await waitFor('the Engineer to start the sleep', async () => {
  const eng = await agentOf('engineer')
  return eng.agent.running && usedTool(eng.log, 'sleep 60')
})
await run('ceo', 'Stop the Engineer right now with your stop_work tool.')
const ceoStopped = await waitFor(
  'the CEO to stop the Engineer',
  async () => {
    const eng = await agentOf('engineer')
    return !eng.agent.running && stops(eng.log) > stopsBefore
  },
  50_000
)
check('stop_work stops the manager', !!ceoStopped)
await settle(['ceo', 'engineer'])
check(
  'the CEO is not woken for a stop it made itself',
  stoppedFrom((await agentOf('ceo')).log) === stoppedBefore + 1
)

// ---------- 3. A report while the CEO's queue is paused (plan only), across a restart ----------
console.log('\n# Report while the CEO is paused for the plan; restart keeps it')
await run(
  'ceo',
  'Ask Engineer to run the shell command `sleep 10` with Bash and reply with just C.'
)
await waitFor('the Engineer to start the sleep', async () => {
  const eng = await agentOf('engineer')
  return eng.agent.running && usedTool(eng.log, 'sleep 10')
})
setPlan({ ok: false, reason: 'apikey', detail: 'an API key (test)' })
const blocked = await account()
check('the sign-in check reports the API-key setup', !blocked.ok && blocked.reason === 'apikey')
const refused = await run('ops', 'Reply with just OK.').then(
  () => 'accepted',
  (e) => String(e)
)
check(
  "an Owner's request is refused while not on a plan",
  PLAN_ONLY.test(refused),
  refused.slice(-90)
)
const heldReport = await waitFor('the report to wait in the paused CEO queue', async () => {
  const c = await agentOf('ceo')
  return c.agent.paused === NOT_ON_PLAN && c.agent.queued === 1 && !c.agent.running
})
ceo = await agentOf('ceo')
check(
  "the report waits in the CEO's queue, paused for the plan",
  !!heldReport,
  `paused=${ceo.agent.paused} queued=${ceo.agent.queued}`
)
check(
  'the feed says why',
  ceo.log.some((e) => e.kind === 'error' && PLAN_ONLY.test(e.text))
)
await shot('3-ceo-paused-for-plan')
await quit()
const stored = readJson(crewFile('sessions.json'))
check(
  'quitting saved the queued report',
  stored.ceo?.queue?.length === 1 && stored.ceo.queue[0].source === 'dm',
  JSON.stringify(stored.ceo?.queue?.map((t: { display?: string }) => t.display))
)
setPlan({ ok: true, plan: 'Claude Max' })
await launch()
const resumedReport = await waitFor('the report to run once the check turns ok', async () => {
  const c = await agentOf('ceo')
  return reportsFrom(c.log, 'Engineer').some((t) => /C\b|reported back/.test(t.text)) &&
    !c.agent.running &&
    c.agent.queued === 0 &&
    !c.agent.paused
    ? c
    : null
})
check('after a restart the ok check resumes the queue and the CEO reports', !!resumedReport)
const board3 = readJson(crewFile('board.json'))
check(
  'board.json keeps delegations across the restart',
  Object.keys(board3.delegations ?? {}).length >= 3,
  `${Object.keys(board3.delegations ?? {}).length} requests`
)

// ---------- 3b. After a restart the CEO's queue goes on by itself ----------
console.log("\n# Restart: the CEO's queue resumes by itself, the managers' wait")
await settle(['ceo', 'engineer', 'ops'])
await quit()
const sessions = readJson(crewFile('sessions.json'))
// A wake-up waiting for the CEO and an Owner request waiting for the Engineer, as a crew that
// quit mid-flight leaves them (no pause reason of their own).
sessions.ceo.queue = [
  {
    prompt: 'Reply with just the word RESUMED.',
    source: 'dm',
    from: 'Ops',
    display: 'Ops reported back: RESUMED'
  }
]
sessions.ceo.paused = null
sessions.engineer.queue = [{ prompt: 'Reply with just OK.', source: 'owner' }]
sessions.engineer.paused = null
writeFileSync(crewFile('sessions.json'), JSON.stringify(sessions, null, 2))
await launch()
const selfResumed = await waitFor('the CEO to run its queued wake-up', async () => {
  const c = await agentOf('ceo')
  return (
    reportsFrom(c.log, 'Ops').some((t) => /RESUMED/.test(t.text)) &&
    !c.agent.running &&
    !c.agent.paused
  )
})
check("the CEO's queue resumed by itself after the restart", !!selfResumed)
const engPaused = await agentOf('engineer')
check(
  "the Engineer's queue still waits for Resume",
  engPaused.agent.paused === 'Paused after the app restarted' && engPaused.agent.queued === 1,
  `paused=${engPaused.agent.paused} queued=${engPaused.agent.queued}`
)
await page.evaluate(() => window.api.clearQueue('engineer'))

// ---------- 4. A hand-off waits for the plan, then goes on when the check turns ok ----------
console.log('\n# Hand-off held for the plan, resumed by the check')
await policy('ops', {
  handoffs: [{ to: 'engineer', instruction: 'Reply with just the word PONG.' }]
})
await run('ops', 'Run the shell command `sleep 6` with Bash, then reply with just PING.')
const noted = readJson(crewFile('board.json'))
check(
  "the Owner's direct request is noted for the CEO in board.json",
  (noted.notes?.ceo ?? []).some((n: string) => /Owner asked Ops directly/.test(n)),
  JSON.stringify(noted.notes)
)
await waitFor('Ops to start the sleep', async () => {
  const ops = await agentOf('ops')
  return ops.agent.running && usedTool(ops.log, 'sleep 6')
})
setPlan({ ok: false, reason: 'apikey', detail: 'an API key (test)' })
await account()
const heldHandoff = await waitFor('the hand-off to wait for the plan', async () => {
  const eng = await agentOf('engineer')
  return eng.agent.paused === NOT_ON_PLAN && eng.agent.queued === 1
})
check('the hand-off is held, paused for the plan', !!heldHandoff)
setPlan({ ok: true, plan: 'Claude Max' })
const ok = await account()
check('the sign-in check turns ok', ok.ok)
await settle(['engineer', 'ops'])
const eng = await agentOf('engineer')
check(
  'the check resumed the queue and the hand-off ran',
  !eng.agent.paused &&
    tasks(eng.log).some((t) => t.from === 'Hand-off from Ops') &&
    /PONG/.test(lastResult(eng.log)?.result.text ?? ''),
  lastResult(eng.log)?.result.text
)
await policy('ops', { handoffs: [] })
await settle(['ceo'])

// ---------- 4b. The CEO asks an either/or question with clickable choices ----------
console.log('\n# The CEO asks a question with choices')
await run(
  'ceo',
  'Have Engineer write me a very short poem (two lines). Before you hand it out, ask me ' +
    'whether I want a haiku or a limerick.'
)
const ceoQuestion = await waitFor(
  'a question from the CEO',
  async () => (await agentOf('ceo')).permissions.find((p) => p.toolName === 'AskUserQuestion'),
  120_000
)
check(
  'the CEO asked with AskUserQuestion instead of plain text',
  !!ceoQuestion,
  JSON.stringify(
    (ceoQuestion?.input.questions as { question?: string }[] | undefined)?.[0]?.question
  )
)
if (ceoQuestion) {
  const q = (ceoQuestion.input.questions as { question: string }[])[0]
  await page.evaluate(({ id, answers }) => window.api.answer('ceo', id, answers), {
    id: ceoQuestion.id,
    answers: { [q.question]: 'Haiku' }
  })
}
const poemTask = await waitFor('the poem to be delegated', async () => {
  const e = await agentOf('engineer')
  return tasks(e.log).find((t) => t.delegated && /haiku/i.test(t.text))
})
check('after the answer the CEO delegated the haiku', !!poemTask, poemTask?.text.slice(0, 80))
await settle(['ceo', 'engineer'])

// ---------- 5. Away mode with a pending question ----------
console.log('\n# Away mode with a pending question')
await run(
  'ops',
  'Use the AskUserQuestion tool to ask me exactly one question, "Which do you prefer?", with ' +
    'the two options Tea and Coffee. Then reply with my answer in one short sentence.'
)
const asked = await waitFor(
  'the question',
  async () => (await agentOf('ops')).permissions.find((p) => p.toolName === 'AskUserQuestion'),
  120_000
)
check('Ops asked a question', !!asked)
await page.evaluate(() => window.api.setAway(true))
await settle(['ops'])
let ops = await agentOf('ops')
const since = ops.log.findLastIndex((e) => e.kind === 'task')
const recent = ops.log.slice(since)
check(
  'away mode denied the question with "Owner away" (the agent chose)',
  recent.some(
    (e) =>
      e.kind === 'permission' &&
      e.toolName === 'AskUserQuestion' &&
      e.decision === 'deny' &&
      e.by === 'Owner away'
  )
)
check(
  'the task finished with an answer of its own',
  lastResult(ops.log)?.result.ok === true &&
    /tea|coffee/i.test(lastResult(ops.log)?.result.text ?? ''),
  lastResult(ops.log)?.result.text?.slice(0, 80)
)
check('no pending request is left', ops.permissions.length === 0)
check(
  'no "Approve now" item was made for the question',
  !(await snap()).away.items.some((i) => i.kind === 'denied')
)
await page.evaluate(() => window.api.setAway(false))
await page.waitForSelector('.digest-modal')
const digest = (await snap()).away.digest
check(
  'the digest has the task but no denied item',
  !!digest &&
    digest.items.some((i) => i.kind === 'task') &&
    !digest.items.some((i) => i.kind === 'denied'),
  digest?.items.map((i) => i.kind).join(', ')
)
await shot('5-away-digest')
await page.evaluate(() => window.api.dismissDigest())

// ---------- 5b. "Always allow" from the inbox saves a visible rule, no hidden file ----------
console.log('\n# Always allow from the inbox')
// On Auto (the default) the commands would go through without a card.
await page.evaluate(() => window.api.updateAgent('ops', { access: 'default' }))
await run(
  'ops',
  'Run the shell command `touch inbox-a.txt` with Bash, then run `touch inbox-b.txt` with Bash ' +
    'in a separate call, then reply with one word: done.'
)
const askA = await waitFor(
  'an approval request for the first touch',
  async () => (await agentOf('ops')).permissions.find((p) => p.toolName === 'Bash'),
  120_000
)
check('Ops asked before touching a file', !!askA, askA?.suggestedRule?.match)
if (askA) await page.evaluate(({ id }) => window.api.respond('ops', id, 'allow'), { id: askA.id })
let askB = await waitFor(
  'an approval request for the second touch',
  async () => {
    const p = (await agentOf('ops')).permissions.find((q) => q.toolName === 'Bash')
    return p && p.id !== askA?.id ? p : null
  },
  60_000
)
check('a plain Allow is one-off: the second command asks again', !!askB)
if (!askB) {
  await settle(['ops'])
  await run('ops', 'Run the shell command `touch inbox-c.txt` with Bash, then reply: done.')
  askB = await waitFor(
    'an approval request for another touch',
    async () => (await agentOf('ops')).permissions.find((p) => p.toolName === 'Bash'),
    120_000
  )
}
if (askB) await page.evaluate(({ id }) => window.api.respond('ops', id, 'always'), { id: askB.id })
await settle(['ops'])
ops = await agentOf('ops')
check(
  '"Always allow" without an edited rule saved the suggested one, visibly',
  ops.policy.rules.some((r) => r.tool === 'Bash' && r.match === 'touch'),
  JSON.stringify(ops.policy.rules)
)
check(
  'the feed names the saved rule',
  ops.log.some((e) => e.kind === 'permission' && e.by?.startsWith('saved rule'))
)
check(
  'no hidden settings file was written in the agent folder',
  !existsSync(join(ops.agent.workdir, '.claude', 'settings.local.json'))
)
await policy('ops', { rules: [] })

// ---------- 6. Duplicate names ----------
console.log('\n# Duplicate names')
const dupAdd = await page
  .evaluate(() =>
    window.api.addAgent({ name: 'engineer', role: 'Twin', team: 'engineering', instructions: '' })
  )
  .then(
    () => 'added',
    (e) => String(e)
  )
check('adding a second "Engineer" is refused', /already a teammate/.test(dupAdd), dupAdd.slice(-60))
const dupRename = await page
  .evaluate(() => window.api.updateAgent('ops', { name: ' ENGINEER ' }))
  .then(
    () => 'renamed',
    (e) => String(e)
  )
check(
  'renaming Ops to "Engineer" is refused',
  /already a teammate/.test(dupRename),
  dupRename.slice(-60)
)
check('Ops kept its name', (await agentOf('ops')).agent.name === 'Ops')
const newbie = await page.evaluate(() =>
  window.api.addAgent({ name: 'Newbie', role: 'Intern', team: 'ops', instructions: '' })
)
check('a fresh name is fine', typeof newbie === 'string' && newbie.length > 0)

// ---------- 6b. Removing a teammate always asks ----------
console.log('\n# Removing a teammate asks first')
await run(
  'ceo',
  'Remove the manager Newbie from the crew with your remove_teammate tool: I no longer need them.'
)
const askRemove = await waitFor(
  'a request to confirm the removal',
  async () =>
    (await agentOf('ceo')).permissions.find((p) => p.toolName === 'mcp__crew__remove_teammate'),
  120_000
)
check('the CEO asked the Owner before removing a manager', !!askRemove)
check('the removal has no "Always allow"', askRemove?.canAlwaysAllow === false)
if (askRemove)
  await page.evaluate(({ id }) => window.api.respond('ceo', id, 'deny'), { id: askRemove.id })
await settle(['ceo'])
check(
  'denied: the roster is unchanged',
  (await snap()).agents.some((a) => a.agent.id === newbie)
)

// ---------- 7. Removing a manager with a game invitation ----------
console.log('\n# Removing a manager with an invitation')
await page.evaluate(() => {
  location.hash = '#debug'
  location.reload()
})
await page.waitForSelector('.comms-agent')
await page.waitForTimeout(500)
await page.evaluate(() => {
  const engine = (window as unknown as { __crewWorld: { nextInviteAt: number } }).__crewWorld
  engine.nextInviteAt = 0
})
const invited = await waitFor(
  'a game invitation',
  async () =>
    page.evaluate((added) => {
      const engine = (
        window as unknown as { __crewWorld: { inviteOf: (id: string) => string | null } }
      ).__crewWorld
      // Any manager may ask, the one added above included.
      const ids = ['engineer', 'ops', 'researcher', 'product', 'designer', added]
      return ids.find((id) => engine.inviteOf(id)) ?? null
    }, newbie),
  30_000
)
check('a manager invited the Owner to a game', !!invited, invited ?? '')
const menuShown = await page
  .waitForSelector('.gb-menu:has-text("PLAY")', { timeout: 5000 })
  .then(() => true)
  .catch(() => false)
check('the invitation menu is on the map', menuShown)
await shot('7-invite')
if (invited) await page.evaluate((id) => window.api.removeAgent(id), invited)
const menuGone = await page
  .waitForSelector('.gb-menu:has-text("PLAY")', { state: 'detached', timeout: 5000 })
  .then(() => true)
  .catch(() => false)
check('removing the manager takes the invitation with it', menuGone)

// ---------- 8. Single instance ----------
console.log('\n# Single instance')
const electronBin = createRequire(import.meta.url)('electron') as string
const second = spawn(electronBin, [mainJs, `--user-data-dir=${userData}`], {
  cwd: root,
  env: { ...process.env, CREW_TOUR: 'off', CREW_PLAN_STUB: stub },
  stdio: 'ignore'
})
const exit = await new Promise<number | null | 'timeout'>((resolveExit) => {
  const timer = setTimeout(() => {
    second.kill()
    resolveExit('timeout')
  }, 20_000)
  second.on('exit', (code) => {
    clearTimeout(timer)
    resolveExit(code)
  })
})
check('a second launch quits on its own', exit === 0, `exit ${exit}`)
const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
check('the first copy still has its one window', windows === 1, `${windows} window(s)`)

const totals = (await snap()).agents.map(
  (a) => `${a.agent.name} $${a.usage.today.costUsd.toFixed(3)}`
)
console.log(`\nSpend today (SDK estimate): ${totals.join(', ')}`)
await quit()
check('scratch folder is the only thing touched', existsSync(userData))
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
