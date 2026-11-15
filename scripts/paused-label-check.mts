// What the roster says about a held queue (stateOf in src/renderer/src/components/status.ts),
// without the app: every reason reads differently and says how many tasks wait.
// Usage: npx tsx scripts/paused-label-check.mts
import { stateOf } from '../src/renderer/src/components/status'
import {
  PAUSED_BUDGET,
  PAUSED_PLAN,
  PAUSED_RESTART,
  PAUSED_STOP,
  type AgentInfo
} from '../src/shared/types'

let failed = 0
const check = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` (got ${got}, want ${want})`}`)
}
const agent = (patch: Partial<AgentInfo>): AgentInfo =>
  ({ status: 'idle', running: false, paused: null, queued: 0, ...patch }) as AgentInfo

const held = (paused: string, queued = 1): { key: string; label: string } =>
  stateOf(agent({ paused, queued }))

check(
  'restart: says why and how many',
  held(PAUSED_RESTART, 2).label,
  'Paused: app restarted · 2 waiting'
)
check('stop: says Stopped', held(PAUSED_STOP).label, 'Stopped · 1 waiting')
check('plan: says why', held(PAUSED_PLAN).label, 'Paused: not on a Claude plan · 1 waiting')
check(
  'usage limit: carries its own reason',
  held("Your plan's limit is reached until 3pm").label,
  "Paused: Your plan's limit is reached until 3pm · 1 waiting"
)
check('budget keeps its label', held(PAUSED_BUDGET).label, 'Out of budget')
check('budget keeps its key', held(PAUSED_BUDGET).key, 'budget')
check('held states share the paused key', held(PAUSED_STOP).key, 'paused')
check('nothing waiting: no count', held(PAUSED_STOP, 0).label, 'Stopped')
check('not held: unchanged', stateOf(agent({})).label, 'Idle')
check(
  'running while held: the status wins',
  stateOf(agent({ paused: PAUSED_STOP, running: true, status: 'thinking' })).label,
  'Thinking'
)

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
