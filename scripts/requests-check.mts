// The Board's per-request counts and labels (F10), without the app.
// Usage: npx tsx scripts/requests-check.mts
import type { RequestTask } from '../src/shared/types'
import { requestCounts, TASK_STATUS } from '../src/renderer/src/components/requests'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`
  )
}
const t = (status: RequestTask['status']): RequestTask => ({ agentId: 'a', task: 'x', status })
check('empty', requestCounts([]), '0 handed out')
check(
  'all kinds',
  requestCounts([t('done'), t('failed'), t('working'), t('done')]),
  '4 handed out · 2 done · 1 failed · 1 working'
)
check('zero counts left out', requestCounts([t('done')]), '1 handed out · 1 done')
check('failed says stopped too', TASK_STATUS.failed, 'Failed or stopped')
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
