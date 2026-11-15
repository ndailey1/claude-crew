// Live check: staff can't ask the Owner directly. Ops (a manager on haiku) hands a decision
// to its staff member Scout (read-only unless RO=0); Scout hands back "Needs a decision:",
// then Ops asks the Owner with AskUserQuestion (2-4 choices, recommended first, no "Other").
// The Owner types "Tangerine" and Ops's final result must carry it.
//   npx electron-vite build && STAFFASK_TMP=<scratch> npx tsx scripts/staff-ask-live.mts
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot, LogEntry } from '../src/shared/types'

const tmp = process.env.STAFFASK_TMP
if (!tmp) throw new Error('Set STAFFASK_TMP')
const root = resolve(tmp, 'staff-ask')
const userData = join(root, 'userData')
const stub = join(root, 'plan.json')
rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
writeFileSync(stub, JSON.stringify({ ok: true, plan: 'Claude Max' }))

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const app: ElectronApplication = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: root,
  env: { ...process.env, CREW_TOUR: 'off', CREW_PLAN_STUB: stub }
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}`)
}
const page: Page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0]
  w.setPosition(-6000, -6000)
  w.webContents.setBackgroundThrottling(false)
})
await page.waitForSelector('.comms-agent')

const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot> =>
  (await snap()).agents.find((a) => a.agent.id === id)!
async function waitFor<T>(
  what: string,
  fn: () => Promise<T | null | undefined | false>,
  ms = 240_000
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

const readOnly = process.env.RO !== '0'
await page.evaluate(
  (ro) =>
    window.api.updateAgent('ops', {
      model: 'haiku',
      staff: [
        {
          key: '',
          name: 'Scout',
          role: 'Looks things up',
          instructions: '',
          model: 'haiku',
          readOnly: ro
        }
      ]
    }),
  readOnly
)
const ops0 = await agentOf('ops')
check(
  `Ops has staff member Scout (readOnly ${readOnly})`,
  ops0.settings.staff.some((s) => s.name === 'Scout' && s.readOnly === readOnly)
)

await page.evaluate(() =>
  window.api.run(
    'ops',
    'Hand this to your staff member Scout with the Agent tool: ' +
      '"The Owner must decide which colour to paint the shed before you can go on. ' +
      'Once you have their pick, reply with that colour in one short sentence." ' +
      'When it is done, reply with the colour chosen in one short sentence.'
  )
)
const q = await waitFor('a question', async () =>
  (await agentOf('ops')).permissions.find((p) => p.toolName === 'AskUserQuestion')
)
check('a question reached the Owner', !!q)
if (q) {
  const qs = q.input.questions as { question: string; options: { label: string }[] }[]
  console.log('  asker:', q.agentName, ' question:', JSON.stringify(qs))
  check('the manager asks, after Scout hands back', q.agentName === 'Ops', q.agentName)
  const opts = qs[0]?.options ?? []
  check('it offers 2-4 choices', opts.length >= 2 && opts.length <= 4, String(opts.length))
  check(
    'first choice marked (Recommended)',
    /\(Recommended\)/.test(opts[0]?.label ?? ''),
    opts[0]?.label
  )
  check('no "Other" choice added', !opts.some((o) => /^other\b/i.test(o.label)))
  // Pick an answer the model can't guess: a typed-in colour.
  await page.evaluate(({ id, answers }) => window.api.answer('ops', id, answers), {
    id: q.id,
    answers: { [qs[0].question]: 'Tangerine' }
  })
}
const done = await waitFor('Ops to finish', async () => {
  const a = await agentOf('ops')
  return !a.agent.running && a.agent.queued === 0 && a
})
const log = (done ?? (await agentOf('ops'))).log
const result = [...log]
  .reverse()
  .find((e): e is Extract<LogEntry, { kind: 'result' }> => e.kind === 'result')
check('Ops task ended ok', result?.result.ok === true)
check(
  "Ops's result carries the Owner's pick",
  /tangerine/i.test(result?.result.text ?? ''),
  result?.result.text?.slice(0, 160)
)
check(
  'the answer is logged as allowed',
  log.some(
    (e) => e.kind === 'permission' && e.toolName === 'AskUserQuestion' && e.decision === 'allow'
  )
)
const closed = new Promise((r) => app.once('close', r))
await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
await closed
console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
