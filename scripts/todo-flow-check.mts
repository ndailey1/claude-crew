// F8: a to-do item is done only when every task the CEO handed out has finished and the CEO
// itself has nothing more to do for the request. No Claude calls.
// Usage: npx tsx scripts/todo-flow-check.mts
import { readFileSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Board } from '../src/main/board'
import { todoDone, todoVerdict } from '../src/main/todo-flow'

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
  const b = board()
  const x = b.recordDelegation('r', 'eng', 'a')
  b.failDelegation('r', x)
  const y = b.recordDelegation('r', 'rev', 'b')
  check('another manager does not cover a failure', b.unretried('r'), 1)
  b.completeDelegation('r', y)
}

const src = readFileSync('src/main/crew.ts', 'utf8')
check(
  'a CEO task ending settles the item',
  /this\.todoSettle\(task\.request, task\)/.test(src),
  true
)
check('a delegated task ending settles the item', /this\.todoSettle\(request\)/.test(src), true)
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
