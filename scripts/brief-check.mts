// The brief a manager gets with a delegated task (delegationBrief) and the report it is asked to
// write back, without the app.
// Usage: npx tsx scripts/brief-check.mts
import { readFileSync } from 'node:fs'
import { delegationBrief } from '../src/main/board'

let failed = 0
const check = (label: string, ok: boolean): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
}

const bare = delegationBrief('Fix the login bug', '', undefined, [])
check('a bare task is just the task', bare === 'Fix the login bug')

const full = delegationBrief('Fix the login bug', 'It is in auth.ts', 'Make login work\nand fast', [
  { name: 'Ada', task: 'Write the tests' },
  { name: 'Bob', task: 'Review\n  the   PR' }
])
check('the task comes first', full.startsWith('Fix the login bug\n\n'))
check('the CEO context is kept', full.includes('Context from the CEO: It is in auth.ts'))
check(
  "the Owner's words are in, on one line",
  full.includes(`The Owner's request this is part of: "Make login work and fast"`)
)
check(
  'each sibling task is listed',
  full.includes('- Ada: Write the tests') && full.includes('- Bob: Review the PR')
)

const many = delegationBrief(
  't',
  '',
  'x'.repeat(5000),
  Array.from({ length: 20 }, (_, i) => ({ name: `M${i}`, task: 'y'.repeat(500) }))
)
check('the Owner request is clipped', many.length < 3000 && many.includes('…'))
check('only the latest siblings are listed', !many.includes('- M0:') && many.includes('- M19:'))

const crew = readFileSync('src/main/crew.ts', 'utf8')
check(
  'delegate builds the brief with delegationBrief',
  /delegationBrief\(task, context,/.test(crew)
)
check(
  'every agent is asked for a Done / Not done / Blocked / Files report',
  ['"Done:"', '"Not done:"', '"Blocked / needs a decision:"', '"Files / branch:"'].every((p) =>
    crew.includes(p)
  )
)

check(
  'the CEO never hands out B in the same turn as A when B needs A',
  /Never hand out B without `after` in the same turn as A/.test(crew) &&
    !/never hold one back/.test(crew)
)
check(
  'managers are told not to end their turn on background checks',
  /Never end your turn while checks or commands you started in the background/.test(crew)
)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
