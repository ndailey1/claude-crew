// F8: a to-do item is done only when every task the CEO handed out has finished and the CEO
// itself has nothing more to do for the request. No Claude calls.
// Usage: npx tsx scripts/todo-flow-check.mts
import { readFileSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Todo } from '../src/shared/types'
import { Board } from '../src/main/board'
import { ceoTurnEnd, staleTodos, takeKind, todoDone, todoVerdict } from '../src/main/todo-flow'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${got}, want ${want})`}`)
}
// Step 1 of 3 done while the CEO is still handing out the rest (F8).
check('first task done, CEO still working: not done', todoDone(1, 1, true), false)
check('tasks still running: not done', todoDone(1, 2, false), false)
check('all tasks done, CEO through: done', todoDone(3, 3, false), true)
check('nothing handed out: not done', todoDone(0, 0, false), false)

// F16 fix 2: a failure keeps the link. Board + todoVerdict as crew.ts composes them: finished
// counts ok tasks, handedOut is board.active, unretried is board.unretried.
const board = (): Board =>
  new Board(
    join(mkdtempSync(join(tmpdir(), 'todo-flow-')), 'board.json'),
    () => [],
    () => {},
    {} as never
  )
const verdict = (b: Board, r: string, finished: number, ceoWork: boolean): string =>
  todoVerdict(finished, b.active(r).length, ceoWork, b.unretried(r))
{
  // Fail, then the CEO re-sends the task and it finishes: done.
  const b = board()
  const first = b.recordDelegation('r', 'eng', 'build it')
  b.failDelegation('r', first)
  check('failed, CEO report queued: still under way', verdict(b, 'r', 0, true), 'wait')
  const again = b.recordDelegation('r', 'eng', 'build it, again')
  check('re-sent and running: still under way', verdict(b, 'r', 0, false), 'wait')
  b.completeDelegation('r', again)
  check('re-sent task finished, CEO through: done', verdict(b, 'r', 1, false), 'done')
}
{
  // Fail and the CEO does not re-send: open, even when another task finished.
  const b = board()
  const first = b.recordDelegation('r', 'eng', 'build it')
  b.failDelegation('r', first)
  check('failed, CEO through, nothing re-sent: open', verdict(b, 'r', 0, false), 'open')
  const other = b.recordDelegation('r', 'rev', 'review it')
  b.completeDelegation('r', other)
  check('another task finished but the failure stands: open', verdict(b, 'r', 1, false), 'open')
  check('...and not done', todoDone(1, 1, false, b.unretried('r')), false)
  check('one failure not re-sent', b.unretried('r'), 1)
}
{
  // The CEO's turn ends after its first task failed fast (no longer active, so handedOut is 0)
  // and its failure report is queued: the item stays under way so the re-sent task counts.
  // ceoTurnEnd is crew.ts taskEnded's decision, with the inputs todoSettle uses.
  const turnEnd = (b: Board, r: string, ok: boolean, finished: number, ceoWork: boolean): string =>
    ceoTurnEnd(ok, finished, b.active(r).length, ceoWork, b.unretried(r))
  const b = board()
  const first = b.recordDelegation('r', 'eng', 'build it')
  b.failDelegation('r', first)
  check(
    'CEO turn ends ok, first task failed, report queued: under way',
    turnEnd(b, 'r', true, 0, true),
    'wait'
  )
  const again = b.recordDelegation('r', 'eng', 'build it, again')
  check('CEO turn ends, re-sent task running: under way', turnEnd(b, 'r', true, 0, false), 'wait')
  b.completeDelegation('r', again)
  check('CEO turn ends, re-sent task finished: done', turnEnd(b, 'r', true, 1, false), 'done')
  check('CEO turn ends ok, nothing delegated: open', turnEnd(board(), 'r', true, 0, false), 'open')
  check('CEO turn failed: open', turnEnd(board(), 'r', false, 0, true), 'open')
}
{
  const b = board()
  const x = b.recordDelegation('r', 'eng', 'a')
  b.failDelegation('r', x)
  const y = b.recordDelegation('r', 'rev', 'b')
  check('another manager does not cover a failure', b.unretried('r'), 1)
  b.completeDelegation('r', y)
}

// F16 fixes 3 and 4.
{
  const t = (status: 'open' | 'doing', request?: string): Todo => ({
    id: '1',
    summary: 's',
    details: 'd',
    agentId: null,
    byId: null,
    byName: 'Owner',
    status,
    createdAt: 1,
    doneAt: null,
    request
  })
  check('start_todo on an open item takes it', takeKind(t('open'), 'r2'), 'take')
  check(
    'start_todo on a doing item of this request: already',
    takeKind(t('doing', 'r1'), 'r1'),
    'already'
  )
  check(
    'start_todo on a doing item of an older request: re-link',
    takeKind(t('doing', 'r1'), 'r2'),
    'relink'
  )
  const todos = [t('doing', 'live'), t('doing', 'gone'), t('doing'), t('open', 'gone')]
  const stale = staleTodos(todos, (r) => r === 'live')
  check('stale: doing with no work, or no request', stale.length, 2)
  check(
    'stale: not the live one, not an open one',
    stale.includes(todos[0]) || stale.includes(todos[3]),
    false
  )
}

const src = readFileSync('src/main/crew.ts', 'utf8')
check('a CEO task ending is decided by ceoTurnEnd', /ceoTurnEnd\(\s*outcome\.ok,/.test(src), true)
check('a delegated task ending settles the item', /this\.todoSettle\(request\)/.test(src), true)
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
