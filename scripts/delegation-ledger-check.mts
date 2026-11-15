// The CEO's delegation list per request (Board.recordDelegation / failDelegation), without the
// app: a delegated task that failed, was stopped or never ran is marked failed, so the same task
// can be sent again; every attempt stays on the list.
// Usage: npx tsx scripts/delegation-ledger-check.mts
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Board, FAILURE_RULE } from '../src/main/board'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`
  )
}
const dir = mkdtempSync(join(tmpdir(), 'crew-ledger-'))
const board = new Board(
  join(dir, 'board.json'),
  () => [],
  () => {},
  {} as never
)

const a = board.recordDelegation('r1', 'ada', 'build it')
board.recordDelegation('r1', 'bob', 'review it')
check('two delegations count', board.delegated('r1').length, 2)
check('a live task is a duplicate', board.hasDelegation('r1', 'ada', ' Build  IT '), true)

board.failDelegation('r1', a)
check('a failed one still counts', board.delegated('r1').length, 2)
check('a failed one is not active', board.active('r1'), ['bob\nreview it'])
check('a failed one can be sent again', board.hasDelegation('r1', 'ada', 'build it'), false)
const again = board.recordDelegation('r1', 'ada', 'build it')
check('the resend counts too', board.delegated('r1').length, 3)
check('the resend is a duplicate', board.hasDelegation('r1', 'ada', 'build it'), true)
board.failDelegation('r1', again)
check('failing the resend marks that one', board.active('r1'), ['bob\nreview it'])

// No limit: a long run of delegations for one request is all recorded and never refused.
for (let i = 0; i < 60; i++) board.recordDelegation('long', 'ada', `step ${i}`)
check('more than 20 delegations are recorded', board.delegated('long').length, 60)
const src = readFileSync('src/main/crew.ts', 'utf8')
check('crew.ts has no delegation cap', /MAX_DELEGATIONS|delegationLimitMessage/.test(src), false)

// F11: after failures the CEO reports to the Owner instead of doing the manager's job.
const crewSrc = readFileSync('src/main/crew.ts', 'utf8')
check('the failure rule says tell the Owner', /tell the Owner plainly/.test(FAILURE_RULE), true)
check(
  'the failure rule forbids doing the work itself',
  /Never do that manager's work yourself/.test(FAILURE_RULE),
  true
)
check(
  "the CEO's standing instructions carry the rule",
  /still needs more work\. "\s*\+\s*FAILURE_RULE/.test(crewSrc),
  true
)
check(
  'a failed report repeats the rule to the CEO',
  /outcome\.ok \|\| outcome\.unfinished \? '' : ` \$\{FAILURE_RULE\}`/.test(
    readFileSync('src/main/board.ts', 'utf8')
  ) && /reportText\(source\.name/.test(crewSrc),
  true
)

// F10: the Board's per-request list.
const q = board.recordDelegation('r2', 'ada', 'task one', '  Build   the\nthing  ')
const q2 = board.recordDelegation('r2', 'bob', 'task two')
board.recordDelegation('r2', 'cy', 'task three')
board.completeDelegation('r2', q)
board.failDelegation('r2', q2)
const r2 = board.requests()[0]
check('the newest request comes first', r2.id, 'r2')
check("the title is the Owner's words on one line", r2.title, 'Build the thing')
check(
  'tasks show done, failed and working',
  r2.tasks.map((t) => `${t.agentId}:${t.status}`),
  ['ada:done', 'bob:failed', 'cy:working']
)
check('a task keeps its text', r2.tasks[0].task, 'task one')
check('a done task still counts', board.delegated('r2').length, 3)
check('a done task is still a duplicate', board.hasDelegation('r2', 'ada', 'task one'), true)
check(
  'active entries carry no mark (the brief reads the manager id from them)',
  board.active('r2'),
  ['ada\ntask one', 'cy\ntask three']
)
board.completeDelegation('r2', q)
check('completing twice changes nothing', board.requests()[0].tasks[0].status, 'done')
check('the snapshot carries the requests', board.snapshot().requests?.[0].id, 'r2')
const again2 = new Board(
  join(dir, 'board.json'),
  () => [],
  () => {},
  {} as never
)
check(
  'requests survive a restart',
  again2.requests()[0].tasks.map((t) => t.status),
  ['done', 'failed', 'working']
)
check('so does the title', again2.requests()[0].title, 'Build the thing')

board.failDelegation(undefined, a)
board.failDelegation('nope', a)
board.failDelegation('r1', undefined)
check('unknown request or entry is ignored', board.active('r1').length, 1)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
