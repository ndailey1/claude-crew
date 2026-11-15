// F8: a to-do item is done only when every task the CEO handed out has finished and the CEO
// itself has nothing more to do for the request. No Claude calls.
// Usage: npx tsx scripts/todo-flow-check.mts
import { readFileSync } from 'node:fs'
import { todoDone } from '../src/main/todo-flow'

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

const src = readFileSync('src/main/crew.ts', 'utf8')
check(
  'a CEO task ending settles the item',
  /this\.todoSettle\(task\.request, task\)/.test(src),
  true
)
check('a delegated task ending settles the item', /this\.todoSettle\(request\)/.test(src), true)
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
