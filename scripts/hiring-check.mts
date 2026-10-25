// The rules of hiring on request (src/main/hiring.ts), checked without any agent or the app:
// off by default, one waiting request per manager, approve / decline, the hire cap (also for
// decisions that overlap), a failed hire changes nothing, removing frees a place, and a saved
// state comes back as it was. Costs nothing.
//   npx tsx scripts/hiring-check.mts
import {
  activeHires,
  cleanHiring,
  decideHire,
  DEFAULT_HIRE_CAP,
  emptyHiring,
  HIRE_SPEND_CAPS,
  markRemoved,
  requestHire
} from '../src/main/hiring.ts'

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const builder = { id: 'builder', name: 'Builder' }
const qa = { name: 'QA', role: 'Tests the app', team: 'engineering' as const, purpose: 'Tests.' }
let n = 0
const make = async (): Promise<string> => `agent-${++n}`

// ---- Off by default ----
const h = emptyHiring()
check('hiring starts off with the default cap', !h.enabled && h.cap === DEFAULT_HIRE_CAP)
check('a request is refused while it is off', !requestHire(h, builder, qa, 'why').ok)
check(
  'the CEO cannot hire while it is off',
  !(await decideHire(h, { decision: 'approve', reason: 'x', spec: qa }, make)).ok && n === 0
)
check(
  'hired agents get default spend caps',
  HIRE_SPEND_CAPS.taskUsd === 1 && HIRE_SPEND_CAPS.dayUsd === 5
)

// ---- Request, decline ----
h.enabled = true
const req = requestHire(h, builder, qa, 'Needs a tester for the e2e failure')
check('a request is accepted and waits', req.ok && h.requests.length === 1, req.message)
check(
  'it carries a note for the CEO with the request id',
  !!req.notify?.text.includes(h.requests[0].id)
)
check('a second request from the same manager is refused', !requestHire(h, builder, qa, 'again').ok)
const id1 = h.requests[0].id
const bad = await decideHire(h, { decision: 'approve', reason: 'x', request: 'nope' }, make)
check('an unknown request id is refused', !bad.ok && h.requests.length === 1)
const declined = await decideHire(
  h,
  { decision: 'decline', reason: 'Researcher is idle', request: id1 },
  make
)
check(
  'decline succeeds, clears the request and hires nobody',
  declined.ok && !h.requests.length && n === 0
)
check(
  'the requester is told the reason',
  declined.notify?.agentId === 'builder' && declined.notify.text.includes('Researcher is idle')
)
check(
  'the decline is logged with who, why and the CEO’s reason',
  h.hires[0]?.status === 'declined' &&
    h.hires[0].by === 'Builder' &&
    h.hires[0].why.includes('tester') &&
    h.hires[0].reason === 'Researcher is idle'
)
check('a decline does not count against the cap', activeHires(h) === 0)

// ---- Approve ----
requestHire(h, builder, qa, 'Needs a tester')
const ok = await decideHire(
  h,
  { decision: 'approve', reason: 'Ongoing work', request: h.requests[0].id },
  make
)
check(
  'approve creates the manager and logs it',
  ok.ok && n === 1 && h.hires[0].status === 'hired' && h.hires[0].agentId === 'agent-1'
)
check('the requester hears the approval', ok.notify?.agentId === 'builder')
check('the hire counts against the cap', activeHires(h) === 1)

// ---- Cap ----
h.cap = 2
check(
  'the CEO can hire on its own with a reason',
  (
    await decideHire(
      h,
      {
        decision: 'approve',
        reason: 'Docs gap',
        why: 'No one writes docs',
        spec: { ...qa, name: 'Writer' }
      },
      make
    )
  ).ok && activeHires(h) === 2
)
check('own hires are logged as the CEO’s', h.hires[0].by === 'CEO')
check('a request is refused at the cap', !requestHire(h, { id: 'ops', name: 'Ops' }, qa, 'x').ok)
const over = await decideHire(
  h,
  { decision: 'approve', reason: 'x', spec: { ...qa, name: 'Third' } },
  make
)
check('an approval is refused at the cap and creates nothing', !over.ok && n === 2)
check(
  'declining still works at the cap',
  (await decideHire(h, { decision: 'decline', reason: 'full', spec: qa }, make)).ok
)

// ---- Overlapping approvals can't both fit ----
const h2 = { ...emptyHiring(), enabled: true, cap: 1 }
let release!: () => void
const slow = (): Promise<string> =>
  new Promise((r) => {
    release = () => r('slow-1')
  })
const first = decideHire(h2, { decision: 'approve', reason: 'a', spec: qa }, slow)
const second = await decideHire(
  h2,
  { decision: 'approve', reason: 'b', spec: { ...qa, name: 'Other' } },
  make
)
check('a second approval while the first is being made is refused', !second.ok)
release()
check('the first then completes', (await first).ok && activeHires(h2) === 1)

// ---- A failed hire changes nothing ----
const h3 = { ...emptyHiring(), enabled: true }
requestHire(h3, builder, qa, 'why')
const failed = await decideHire(
  h3,
  { decision: 'approve', reason: 'r', request: h3.requests[0].id },
  async () => {
    throw new Error('There is already a teammate called QA')
  }
)
check(
  'a failed hire reports why, keeps the request and counts nothing',
  !failed.ok &&
    failed.message.includes('already a teammate') &&
    h3.requests.length === 1 &&
    activeHires(h3) === 0 &&
    !h3.hires.length
)
check(
  'the same hire can then be retried (cap slot was released)',
  (await decideHire(h3, { decision: 'approve', reason: 'r', request: h3.requests[0].id }, make)).ok
)

// ---- Remove frees a place ----
check(
  'removing a hired manager marks it removed',
  markRemoved(h, 'agent-1') &&
    h.hires.some((r) => r.agentId === 'agent-1' && r.status === 'removed')
)
check(
  'that frees a place under the cap',
  activeHires(h) === 1 && requestHire(h, { id: 'ops', name: 'Ops' }, qa, 'x').ok
)
check('removing something that was not hired does nothing', !markRemoved(h, 'ceo'))

// ---- Saved state ----
const restored = cleanHiring(JSON.parse(JSON.stringify(h)))
check(
  'a saved state comes back with its waiting requests and log',
  restored.requests.length === h.requests.length &&
    restored.hires.length === h.hires.length &&
    restored.cap === h.cap &&
    restored.enabled
)
const junk = cleanHiring({ enabled: 'yes', cap: 999, requests: [null, 5], hires: 'x' })
check(
  'junk in the file is tidied: off, default cap, nothing listed',
  !junk.enabled && junk.cap === DEFAULT_HIRE_CAP && !junk.requests.length && !junk.hires.length
)
check('an empty file gives the off default', !cleanHiring(undefined).enabled)
const long = requestHire(
  { ...emptyHiring(), enabled: true },
  builder,
  { ...qa, name: 'A very long manager name' },
  'x'
)
const cut = { ...emptyHiring(), enabled: true }
requestHire(cut, builder, { ...qa, name: 'A very long manager name' }, 'x')
check('names are cut to 12 characters', long.ok && cut.requests[0].name === 'A very long ')

console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
