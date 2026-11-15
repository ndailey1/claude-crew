// What a task that ended on the plan's usage limit reports (usageLimitText), without the app: it
// reads as a limit to wait out, says when it resets if Claude said so, and passes on Claude's words.
// Usage: npx tsx scripts/usage-limit-check.mts
import { usageLimitText } from '../src/main/agent'

let failed = 0
const check = (label: string, ok: boolean, got: string): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${JSON.stringify(got)})`}`)
}

const resetsAt = Date.UTC(2026, 10, 16, 15, 30) / 1000
const reset = new Date(resetsAt * 1000).toLocaleString([], {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit'
})
const withReset = usageLimitText({ status: 'rejected', resetsAt }, '')
check('says it is not a crash', withReset.includes('not a crash'), withReset)
check('says when it resets', withReset.includes(`It resets ${reset}.`), withReset)

const noReset = usageLimitText({ status: 'rejected' }, '')
check('without a reset time, no "resets"', !noReset.includes('resets'), noReset)
check('without a reset time, still not a crash', noReset.includes('not a crash'), noReset)

const said = usageLimitText({ status: 'rejected' }, ': foo')
check('passes on what Claude said', said.endsWith('Claude said: foo'), said)

const empty = usageLimitText({ status: 'rejected' }, '  ')
check('an empty detail adds nothing', !empty.includes('Claude said'), empty)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
