// Which conversation a task continues (resumeFor in src/main/agent.ts), without the app: a
// message the Owner types continues their own last conversation and an Approve now the one it was
// denied in, even when a DM or a delegated task ran in between; a task restarted after it
// began goes back to its own; otherwise the member's setting decides.
// Usage: npx tsx scripts/resume-check.mts
import { resumeFor } from '../src/main/agent'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${got}, want ${want})`}`)
}
const today = '2026-11-11'
// The Owner's task ran in "owner"; a DM ran after it, in "dm".
const last = { sessionId: 'dm', sessionDay: today, ownerSessionId: 'owner' }
const task = { conversation: 'task' as const }

check('a new task starts fresh', resumeFor({}, task, last, today), undefined)
check(
  'what the Owner types continues their conversation, not the DM’s',
  resumeFor({ followUp: true }, task, last, today),
  'owner'
)
check(
  'what the Owner types with no Owner conversation yet: the last one',
  resumeFor({ followUp: true }, task, { ...last, ownerSessionId: null }, today),
  'dm'
)
check(
  'Approve now continues the conversation it was denied in',
  resumeFor({ resumeId: 'denied-in' }, task, last, today),
  'denied-in'
)
check(
  'a task restarted after it began goes back to its own',
  resumeFor({ resumeId: 'its-own' }, task, last, today),
  'its-own'
)
check('the CEO keeps the day', resumeFor({}, { conversation: 'day' }, last, today), 'dm')
check(
  'the CEO starts fresh on a new day',
  resumeFor({}, { conversation: 'day' }, last, '2026-11-12'),
  undefined
)
check('Guide always continues', resumeFor({}, { conversation: undefined }, last, today), 'dm')

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
