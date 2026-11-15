// Live (Haiku, tiny tasks): a manager's task stays open while a command runs in the background,
// shows "Waiting for …" on the roster and ends only when the command does; a command that
// outlasts the limit ends the task as NOT FINISHED and the CEO is told; and the CEO's `after`
// holds a task until the one it needs has finished (and cancels it when that is stopped).
//   npx electron-vite build && WAIT_TMP=<scratch> npx tsx scripts/wait-live.mts
import './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AccountCheck, AgentSnapshot, CrewSnapshot, LogEntry } from '../src/shared/types'

const tmp = process.env.WAIT_TMP
if (!tmp) throw new Error('Set WAIT_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'wait-live')
const userData = join(root, 'userData')
const stub = join(root, 'plan.json')
const mainJs = resolve('out/main/index.js')
const MODEL = 'haiku'
const LIMIT_MS = 45_000

rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
writeFileSync(stub, JSON.stringify({ ok: true, plan: 'Claude Max' } satisfies AccountCheck))

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const app: ElectronApplication = await electron.launch({
  args: [mainJs, `--user-data-dir=${userData}`],
  cwd: root,
  env: {
    ...process.env,
    CREW_TOUR: 'off',
    CREW_PLAN_STUB: stub,
    CREW_BG_LIMIT_MS: String(LIMIT_MS),
    CREW_BG_TICK_MS: '2000'
  }
})
const page: Page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
await page.waitForSelector('.comms-agent')

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot> =>
  (await snap()).agents.find((a) => a.agent.id === id)!
const tasks = (log: LogEntry[]): Extract<LogEntry, { kind: 'task' }>[] =>
  log.filter((e): e is Extract<LogEntry, { kind: 'task' }> => e.kind === 'task')
const run = (id: string, prompt: string): Promise<number> =>
  page.evaluate(({ id, prompt }) => window.api.run(id, prompt), { id, prompt })
async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 150_000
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

for (const id of ['ceo', 'engineer', 'ops'])
  await page.evaluate(({ id, m }) => window.api.updateAgent(id, { model: m }), { id, m: MODEL })
for (const id of ['engineer', 'ops'])
  await page.evaluate(
    ({ id }) =>
      window.api.setPolicy(id, {
        rules: [
          { tool: 'Bash', match: 'sleep' },
          { tool: 'Bash', match: 'echo' }
        ]
      }),
    { id }
  )

// ---------- 1. A background command keeps the task open ----------
console.log('\n# Background command keeps the task open')
const marker = join(root, 'bg-done.txt')
await run(
  'engineer',
  'This is a test of the app. Using the Bash tool with run_in_background set to true, run ' +
    `\`sleep 20; echo finished > ${marker}\`. As soon as it has started, end your turn with just ` +
    'the word "started". Do NOT wait for it and do not poll it, even if told otherwise.'
)
const waiting = await waitFor('the roster to say Waiting for', async () => {
  const e = await agentOf('engineer')
  return /^Waiting for/.test(e.agent.activity) && e
})
check('the roster says Waiting for … while it runs', !!waiting, waiting?.agent.activity)
check('the task is still running, not done', !!waiting?.agent.running)
check('the command has not finished yet', !existsSync(marker))
const ended = await waitFor('the task to end', async () => {
  const e = await agentOf('engineer')
  return !e.agent.running && e
})
check('the task ended after the command did', !!ended && existsSync(marker))
check(
  'the task ended done, not failed',
  !!ended && ended.log.some((e) => e.kind === 'result' && e.result.ok)
)

// ---------- 2. A command that outlasts the limit ----------
console.log('\n# Past the limit: NOT FINISHED, and the CEO is told')
await run(
  'ceo',
  'Ask Ops with delegate to do this: using the Bash tool with run_in_background set to true, ' +
    'run `sleep 600`, and as soon as it has started end the turn with just "started" ' +
    '(do not wait for it).'
)
const notFinished = await waitFor(
  'the CEO to be told it did not finish',
  async () => {
    const c = await agentOf('ceo')
    return tasks(c.log).some((t) => t.from === 'Ops' && /not finished/i.test(t.text)) && c
  },
  LIMIT_MS + 120_000
)
check('the CEO is told the task was NOT FINISHED', !!notFinished)
const opsAfter = await agentOf('ops')
check('the limit ended the task', !opsAfter.agent.running)
check(
  'it says what was still running',
  opsAfter.log.some(
    (e) =>
      e.kind === 'result' && /NOT FINISHED: .+ was still running after \d+ min/.test(e.result.text)
  )
)
await waitFor('the CEO to finish its report', async () => {
  const c = await agentOf('ceo')
  return !c.agent.running && c.agent.queued === 0 && c
})

// ---------- 3. delegate with `after` ----------
console.log('\n# after: B starts only when A has finished')
const aStart = Date.now()
const opsTasksBefore = tasks((await agentOf('ops')).log).length
await run(
  'ceo',
  'Two steps, handed out in ONE turn with two delegate calls. Step A: ask Engineer to run ' +
    '`sleep 25` with Bash and then reply with just AAA. Step B: ask Ops to reply with just ' +
    'the word BBB, and use delegate\'s `after` option set to ["Engineer"] on step B because it ' +
    'needs step A first.'
)
const bHeld = await waitFor('step B to be held', async () => {
  const c = await agentOf('ceo')
  const e = await agentOf('engineer')
  return e.agent.running && !c.agent.running && c
})
const opsDuring = await agentOf('ops')
check(
  'Ops has not started while the Engineer works',
  !!bHeld && !opsDuring.agent.running && tasks(opsDuring.log).length === opsTasksBefore,
  JSON.stringify({ running: opsDuring.agent.running, q: opsDuring.agent.queued })
)
const reqs = await page.evaluate(() => window.api.snapshot().then((s) => s.board.requests))
check(
  'the Board shows step B as waiting',
  reqs.some((r) => r.tasks.some((t) => t.status === 'waiting')),
  JSON.stringify(reqs[0]?.tasks.map((t) => t.status))
)
const bRan = await waitFor('Ops to start step B', async () => {
  const o = await agentOf('ops')
  return tasks(o.log).some((t) => t.delegated && /BBB/.test(t.text)) && o
})
check('Ops starts once the Engineer is done', !!bRan)
const engineerDone = (await agentOf('engineer')).log.filter((e) => e.kind === 'result').at(-1)
check(
  'B started after A ended',
  !!bRan &&
    !!engineerDone &&
    engineerDone.ts <= (tasks(bRan.log).find((t) => /BBB/.test(t.text))?.ts ?? 0),
  `A ended ${engineerDone ? engineerDone.ts - aStart : '?'}ms after start`
)
check(
  "B's brief has A's report",
  !!bRan && tasks(bRan.log).some((t) => /AAA/.test(t.text) && /waiting for/i.test(t.text))
)

console.log('\n# after: a stopped A cancels B and wakes the CEO')
await run(
  'ceo',
  'Two steps, handed out in ONE turn with two delegate calls. Step A: ask Engineer to run ' +
    '`sleep 120` with Bash and then reply AAA. Step B: ask Ops to reply with just CCC, with ' +
    'delegate\'s `after` set to ["Engineer"] because it needs step A first.'
)
await waitFor('Engineer to start the sleep', async () => {
  const e = await agentOf('engineer')
  const c = await agentOf('ceo')
  return e.agent.running && !c.agent.running && e
})
const ceoBefore = tasks((await agentOf('ceo')).log).length
await page.evaluate(() => window.api.stop('engineer'))
const cancelled = await waitFor('the CEO to be told B could not start', async () => {
  const c = await agentOf('ceo')
  return (
    tasks(c.log)
      .slice(ceoBefore)
      .some((t) => /could not start/.test(t.text)) && c
  )
})
check('the CEO is woken when A is stopped', !!cancelled)
const opsEnd = await agentOf('ops')
check('Ops never ran step B', !tasks(opsEnd.log).some((t) => /CCC/.test(t.text)))

await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
console.log(failures ? `\n${failures} FAILED` : '\nAll passed')
process.exit(failures ? 1 : 0)
