// delegate's `after`: a task held until the named tasks finish OK (Board.hold / settle), without
// the app. It starts with their reports added, is cancelled (and whatever waited for it) when
// one fails, shows as waiting on the Board, and survives a restart.
// Usage: npx tsx scripts/after-check.mts
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Board } from '../src/main/board'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`
  )
}
const dir = mkdtempSync(join(tmpdir(), 'after-check-'))
const file = join(dir, 'board.json')
const open = (): Board =>
  new Board(
    file,
    () => [],
    () => {},
    {} as never
  )
const board = open()
const R = 'r1'
const held = (entry: string, manager: string, after: string[], prompt = 'review it'): void =>
  board.hold({ id: entry, request: R, entry, managerId: manager, prompt, from: 'CEO', after })

// Investigator's pre-check, then Reviewer's review that waits for it.
const pre = board.recordDelegation(R, 'inv', 'pre-check')
check('open task found for the manager', board.openFor(R, 'inv'), {
  entries: [pre],
  finished: false
})
check('no task for another manager', board.openFor(R, 'rev'), { entries: [], finished: false })
const review = board.recordDelegation(R, 'rev', 'review')
held(review, 'rev', [pre])
const status = (): unknown => board.requests()[0].tasks.map((t) => t.status)
check('the held task shows as waiting', status(), ['working', 'waiting'])
check('the Board says who it waits for', board.requests()[0].tasks[1].waitingOn, ['inv'])
check('a held task counts as under way', board.active(R).length, 2)
check('the same held task is a duplicate', board.hasDelegation(R, 'rev', 'review'), true)

// It survives a restart.
const again = open()
check('held task survives a restart', again.heldTasks(R).length, 1)
check('waiting status survives a restart', again.requests()[0].tasks[1].status, 'waiting')

// Pre-check finishes OK: the review starts, with the report in its brief.
board.completeDelegation(R, pre)
const ok = board.settle(R, pre, true, 'all 25 checks passed')
check(
  'review starts',
  ok.start.map((h) => h.managerId),
  ['rev']
)
check('nothing cancelled', ok.cancelled.length, 0)
check('brief has the report', ok.start[0].prompt.includes('- inv: all 25 checks passed'), true)
check('brief keeps the original task', ok.start[0].prompt.startsWith('review it'), true)
check('no longer held', board.heldTasks(R).length, 0)
check('now working', status(), ['done', 'working'])
board.completeDelegation(R, review)
check('then done', status(), ['done', 'done'])
check('settling twice starts nothing', board.settle(R, pre, true, 'x').start.length, 0)

// Two things to wait for: starts only when both are in.
const board2 = open()
const R2 = 'r2'
const a = board2.recordDelegation(R2, 'a', 'build')
const b = board2.recordDelegation(R2, 'b', 'docs')
const c = board2.recordDelegation(R2, 'c', 'ship')
board2.hold({
  id: c,
  request: R2,
  entry: c,
  managerId: 'c',
  prompt: 'ship',
  from: 'CEO',
  after: [a, b]
})
board2.completeDelegation(R2, a)
check('first of two: not yet', board2.settle(R2, a, true, 'built').start.length, 0)
board2.completeDelegation(R2, b)
const both = board2.settle(R2, b, true, 'documented')
check(
  'second of two: starts',
  both.start.map((h) => h.managerId),
  ['c']
)
check('brief has both reports', /- a: built\n- b: documented/.test(both.start[0].prompt), true)

// A failure: the held task is cancelled and marked failed, and so is whatever waited for it.
const R3 = 'r3'
const x = board2.recordDelegation(R3, 'x', 'step 1')
const y = board2.recordDelegation(R3, 'y', 'step 2')
const z = board2.recordDelegation(R3, 'z', 'step 3')
board2.hold({
  id: y,
  request: R3,
  entry: y,
  managerId: 'y',
  prompt: 'step 2',
  from: 'CEO',
  after: [x]
})
board2.hold({
  id: z,
  request: R3,
  entry: z,
  managerId: 'z',
  prompt: 'step 3',
  from: 'CEO',
  after: [y]
})
board2.failDelegation(R3, x)
const bad = board2.settle(R3, x, false, 'boom')
check(
  'failure cancels the held task and what waited for it',
  bad.cancelled.map((h) => h.managerId),
  ['y', 'z']
)
check('nothing started', bad.start.length, 0)
check(
  'both marked failed',
  board2.requests()[0].tasks.map((t) => t.status),
  ['failed', 'failed', 'failed']
)
check('none left held', board2.heldTasks(R3).length, 0)
check('a cancelled task can be sent again', board2.hasDelegation(R3, 'y', 'step 2'), false)

// openFor: a finished one counts as finished, a failed one is not waited for.
const R4 = 'r4'
const d = board2.recordDelegation(R4, 'd', 'one')
board2.completeDelegation(R4, d)
check('finished work needs no wait', board2.openFor(R4, 'd'), { entries: [], finished: true })
const e = board2.recordDelegation(R4, 'e', 'two')
board2.failDelegation(R4, e)
check('failed work is not open', board2.openFor(R4, 'e'), { entries: [], finished: false })

// A manager is removed: their held task is dropped, and so is whatever waited for it.
const R5 = 'r5'
const a5 = board2.recordDelegation(R5, 'x', 'step 1')
const b5 = board2.recordDelegation(R5, 'y', 'step 2')
const c5 = board2.recordDelegation(R5, 'z', 'step 3')
board2.hold({
  id: b5,
  request: R5,
  entry: b5,
  managerId: 'y',
  prompt: 'step 2',
  from: 'CEO',
  after: [a5]
})
board2.hold({
  id: c5,
  request: R5,
  entry: c5,
  managerId: 'z',
  prompt: 'step 3',
  from: 'CEO',
  after: [b5]
})
check(
  'removing a manager drops their held task and what waited for it',
  board2.dropHeld('y').map((h) => h.entry),
  [b5, c5]
)
check('none left held after the removal', board2.heldTasks(R5).length, 0)
check(
  'dropped tasks marked failed',
  board2
    .requests()
    .find((r) => r.id === R5)
    ?.tasks.map((t) => t.status),
  ['working', 'failed', 'failed']
)
check('the first finishing starts nothing', board2.settle(R5, a5, true, 'ok').start.length, 0)
check('removing a manager with nothing held drops nothing', board2.dropHeld('nobody'), [])

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
