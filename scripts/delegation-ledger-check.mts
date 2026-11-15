// The CEO's delegation list per request (Board.recordDelegation / forgetDelegation), without the
// app: a delegated task that failed, was stopped or never ran is taken off again, so the same
// task can be sent again and it doesn't use up the request's allowance; one that finished stays.
// Usage: npx tsx scripts/delegation-ledger-check.mts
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
const dir = mkdtempSync(join(tmpdir(), 'crew-ledger-'))
const board = new Board(
  join(dir, 'board.json'),
  () => [],
  () => {},
  {} as never
)

const a = board.recordDelegation('r1', 'ada', 'build it')
const b = board.recordDelegation('r1', 'bob', 'review it')
check('two delegations count', board.delegated('r1').length, 2)

board.forgetDelegation('r1', a)
check('a failed one is given back', board.delegated('r1'), ['bob\nreview it'])
const again = board.recordDelegation('r1', 'ada', 'build it')
check('the same task can be recorded again', board.delegated('r1').length, 2)

board.forgetDelegation('r1', a)
board.forgetDelegation('r1', a)
check('forgetting removes one entry at a time', board.delegated('r1').length, 1)
check('the finished one stays', board.delegated('r1'), ['bob\nreview it'])
void b
void again
board.forgetDelegation(undefined, a)
board.forgetDelegation('nope', a)
board.forgetDelegation('r1', undefined)
check('unknown request or entry is ignored', board.delegated('r1').length, 1)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
