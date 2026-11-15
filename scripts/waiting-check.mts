/* eslint-disable @typescript-eslint/no-explicit-any */
// A manager's task is held open while commands it started in the background still run, shows
// "Waiting for X, N min" on the roster, and ends as NOT FINISHED when the wait outlasts the
// limit (src/main/agent.ts). Drives the session with the SDK's own messages; no Claude needed.
// Usage: npx tsx scripts/waiting-check.mts
import './test-env.mts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.CREW_BG_LIMIT_MS = '400'
process.env.CREW_BG_TICK_MS = '50'
const { AgentSession } = await import('../src/main/agent')
const { emptyAgentUsage } = await import('../src/main/policy')

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${got}, want ${want})`}`)
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const dir = mkdtempSync(join(tmpdir(), 'waiting-check-'))
const make = (): { s: any; stopped: string[]; closed: () => boolean } => {
  const s: any = new AgentSession(
    {
      id: 'eng',
      name: 'Engineer',
      role: 'Builds',
      persona: '',
      workdir: dir,
      team: 'engineering',
      accent: 0,
      look: 'a' as never,
      skin: 0,
      extraDirs: [],
      model: null,
      access: 'ask' as never,
      blockedTools: [],
      staff: [],
      caps: {} as never,
      rules: []
    },
    () => {},
    undefined,
    undefined,
    {
      sessionId: null,
      log: [],
      queue: [],
      current: null,
      paused: null,
      usage: emptyAgentUsage(),
      totals: null
    }
  )
  const stopped: string[] = []
  let closed = false
  s.sawInit = true
  s.current = { prompt: 'x', source: 'delegated' }
  s.abort = new AbortController()
  s.live = { stopTask: async (id: string) => void stopped.push(id), close: () => (closed = true) }
  return { s, stopped, closed: () => closed }
}
const changed = (tasks: object[]): object => ({
  type: 'system',
  subtype: 'background_tasks_changed',
  tasks
})
const bash = (id: string, description: string, extra: object = {}): object => ({
  task_id: id,
  task_type: 'local_bash',
  description,
  ...extra
})
const result = (text: string): object => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: text,
  session_id: 'sid',
  total_cost_usd: 0,
  num_turns: 1,
  duration_ms: 1000,
  modelUsage: {}
})
const agent = (s: any): { status: string; activity: string } => s.snapshot().agent

// 1. A background command is running when the turn ends: the task is held.
{
  const { s } = make()
  s.handle(changed([bash('b1', 'tour-check live')]))
  s.handle(result('checks are running'))
  check('held: no outcome while a command runs', s.outcome, null)
  check('held: roster says Waiting for', agent(s).activity, 'Waiting for tour-check live')
  check('held: status stays working', agent(s).status, 'thinking')
  // The command ends; the SDK wakes the manager, who reports, and a new result ends the task.
  s.handle(changed([]))
  check('wait over: back to Thinking', agent(s).activity, 'Thinking…')
  check('wait over: still not done before the new result', s.outcome, null)
  s.handle(result('all 25 checks passed'))
  check('new result completes the task', s.outcome?.ok, true)
  check('new result carries the real report', s.outcome?.text, 'all 25 checks passed')
  check('not marked unfinished', s.outcome?.unfinished, undefined)
  s.stopWait()
}

// 2. No background work: ends at once, as before.
{
  const { s } = make()
  s.handle(result('done'))
  check('nothing running: completes at once', s.outcome?.ok, true)
}

// 3. task_started (local_bash) alone holds; task_notification releases.
{
  const { s } = make()
  s.handle({
    type: 'system',
    subtype: 'task_started',
    task_id: 't1',
    task_type: 'local_bash',
    description: 'sleep 60',
    is_backgrounded: true
  })
  s.handle(result('started it'))
  check('task_started local_bash holds', s.outcome, null)
  s.handle({ type: 'system', subtype: 'task_notification', task_id: 't1', status: 'completed' })
  check('task_notification releases', agent(s).activity, 'Thinking…')
  s.stopWait()
}

// 4. Ambient watchers, sub-agents and foreground commands do not hold the task.
{
  const { s } = make()
  s.handle(
    changed([
      bash('w', 'watcher', { ambient: true }),
      { task_id: 'a', task_type: 'local_agent', description: 'staff' }
    ])
  )
  s.handle({
    type: 'system',
    subtype: 'task_started',
    task_id: 'f',
    task_type: 'local_bash',
    description: 'ls',
    is_backgrounded: false
  })
  s.handle(result('done'))
  check('ambient / agent / foreground do not hold', s.outcome?.ok, true)
}

// 4b. A command that does not say whether it is in the background is not counted as background.
{
  const { s } = make()
  s.handle({
    type: 'system',
    subtype: 'task_started',
    task_id: 'u',
    task_type: 'local_bash',
    description: 'make'
  })
  s.handle(result('done'))
  check('a command with no background flag does not hold', s.outcome?.ok, true)
}

// 5. The roster shows how long it has waited.
{
  const { s } = make()
  s.handle(changed([bash('b1', 'tour-check')]))
  s.handle(result('running'))
  s.waitSince = Date.now() - 12 * 60_000 - 5000
  check('minutes on the roster', s.waitingFor(), 'Waiting for tour-check, 12 min')
  s.stopWait()
}

// 6. A command that never ends: the task ends NOT FINISHED at the limit and the command is stopped.
{
  const { s, stopped, closed } = make()
  s.handle(changed([bash('b9', 'sleep 99999')]))
  s.handle(result('started it'))
  check('limit: held at first', s.outcome, null)
  await sleep(900)
  check('limit: ended', !!s.outcome, true)
  check('limit: not ok', s.outcome?.ok, false)
  check('limit: says what was running', s.outcome?.unfinished, 'sleep 99999')
  check(
    'limit: text starts NOT FINISHED',
    String(s.outcome?.text).startsWith('NOT FINISHED: sleep 99999'),
    true
  )
  check('limit: command stopped', stopped.join(), 'b9')
  check('limit: session closed', closed(), true)
  check('limit: timer cleared', s.bgTimer, undefined)
}

// 7. The session ends on its own with work still running: also NOT FINISHED.
{
  const { s } = make()
  s.handle(changed([bash('b1', 'tour-check')]))
  s.handle(result('running'))
  s.complete(s.interim.result, s.bgNames())
  check('session end: unfinished', s.outcome?.unfinished, 'tour-check')
  check('session end: not ok', s.outcome?.ok, false)
  check('session end: roster says failed', agent(s).status, 'failed')
  check(
    'session end: result bubble says failed',
    s.snapshot().log.findLast((e: any) => e.kind === 'result')?.result.ok,
    false
  )
  s.stopWait()
}

// 8. The CEO's report: NOT FINISHED leads, and is not worded as finished or as a failure.
{
  const { reportText, FAILURE_RULE } = await import('../src/main/board')
  const args = [
    'Investigator',
    'the task you delegated',
    'pre-check',
    'ran the checks',
    ''
  ] as const
  const nf = reportText(...args, { ok: false, unfinished: 'tour-check' })
  check(
    'report leads with NOT FINISHED',
    nf.startsWith('NOT FINISHED: tour-check still running.'),
    true
  )
  check('report is not worded as finished', /finished the task/.test(nf), false)
  check(
    'report says did NOT FINISH',
    nf.includes('Investigator did NOT FINISH the task you delegated'),
    true
  )
  check('report has no failure rule', nf.includes(FAILURE_RULE), false)
  const ok = reportText(...args, { ok: true })
  check(
    'finished report unchanged',
    ok.startsWith('Investigator finished the task you delegated: "pre-check".'),
    true
  )
  check(
    'failed report keeps the failure rule',
    reportText(...args, { ok: false }).includes(FAILURE_RULE),
    true
  )
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
