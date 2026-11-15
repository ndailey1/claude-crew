// What a manager's queue does after an app restart (AgentSession.resumeDelegated in
// src/main/agent.ts), without Claude: work the CEO delegated carries on by itself, anything
// else stays held for the Owner. Sessions are shut down at once, so no task really starts.
// Usage: npx tsx scripts/restart-hold-check.mts
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentSession, PAUSED_RESTART, resumesAlone, type QueuedTask } from '../src/main/agent'
import { emptyAgentUsage } from '../src/main/policy'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${got}, want ${want})`}`)
}
const task = (source: QueuedTask['source']): QueuedTask => ({ prompt: 'x', source })

check('only delegated work carries on', resumesAlone([task('delegated'), task('delegated')]), true)
check('an empty queue has nothing to resume', resumesAlone([]), false)
check('an Owner task waits', resumesAlone([task('delegated'), task('owner')]), false)
check('a DM waits', resumesAlone([task('dm')]), false)
check('a hand-off waits', resumesAlone([task('handoff')]), false)
check('an approved action waits', resumesAlone([task('approved')]), false)
check('a task with no source waits', resumesAlone([{ prompt: 'x' }]), false)

const dir = mkdtempSync(join(tmpdir(), 'restart-hold-'))
// A manager restored from disk: `current` was cut off by quitting, `queue` was waiting.
const restore = (current: QueuedTask | null, queue: QueuedTask[]): AgentSession => {
  const s = new AgentSession(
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
      queue,
      current,
      paused: null,
      usage: emptyAgentUsage(),
      totals: null
    }
  )
  s.shutdown()
  return s
}
const paused = (s: AgentSession): string | null => s.snapshot().agent.paused

const mid = restore(task('delegated'), [task('delegated')])
check('restored queue starts held', paused(mid), PAUSED_RESTART)
mid.resumeDelegated()
check('a delegated task cut off and one waiting both resume', paused(mid), null)

const mixed = restore(task('delegated'), [task('owner')])
mixed.resumeDelegated()
check('a queue with an Owner task stays held', paused(mixed), PAUSED_RESTART)
check('and keeps both tasks', mixed.snapshot().agent.queued, 2)

const empty = restore(null, [])
empty.resumeDelegated()
check('an empty queue is not held', paused(empty), null)

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
