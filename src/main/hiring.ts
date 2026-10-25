import { randomUUID } from 'node:crypto'
import type {
  BudgetCaps,
  HireRecord,
  HireRequest,
  HireSpec,
  HiringState,
  TeamId
} from '../shared/types'

// Hiring on request: the rules, kept apart from the crew so they can be checked without agents.
// Everything here is enforced in code; the CEO's judgment is not the protection.

// The most managers that may be hired this way at once, until the Owner changes it.
export const DEFAULT_HIRE_CAP = 3
// What every manager hired this way may spend, until the Owner sets its own limits in Config.
export const HIRE_SPEND_CAPS: BudgetCaps = { taskTurns: 20, taskUsd: 1, dayUsd: 5 }
const MAX_REQUESTS = 10
const MAX_RECORDS = 50
const TEAMS: TeamId[] = ['engineering', 'research', 'product', 'ops', 'design']

export const emptyHiring = (): HiringState => ({
  enabled: false,
  cap: DEFAULT_HIRE_CAP,
  requests: [],
  hires: []
})

// Hires being created right now; they count against the cap so two decisions can't both fit.
const inFlight = new WeakMap<HiringState, number>()

export const activeHires = (h: HiringState): number =>
  h.hires.filter((r) => r.status === 'hired').length

const clip = (v: unknown, n: number): string =>
  String(v ?? '')
    .trim()
    .slice(0, n)

// What runtime.json held, tidied (so a hand-edited or older file can't break hiring).
export function cleanHiring(raw: unknown): HiringState {
  const r = (raw ?? {}) as Partial<HiringState>
  const cap = Number(r.cap)
  return {
    enabled: r.enabled === true,
    cap: Number.isInteger(cap) && cap >= 0 && cap <= 20 ? cap : DEFAULT_HIRE_CAP,
    requests: Array.isArray(r.requests)
      ? r.requests.filter((q) => q && typeof q.id === 'string' && typeof q.byId === 'string')
      : [],
    hires: Array.isArray(r.hires)
      ? r.hires.filter((q) => q && typeof q.id === 'string' && typeof q.status === 'string')
      : []
  }
}

export function cleanSpec(raw: Partial<HireSpec>): HireSpec | string {
  const name = clip(raw.name, 12)
  if (!name) return 'Give the new manager a short name (12 characters at most).'
  return {
    name,
    role: clip(raw.role, 60) || 'Team member',
    team: TEAMS.includes(raw.team as TeamId) ? (raw.team as TeamId) : 'engineering',
    purpose: clip(raw.purpose, 300)
  }
}

const OFF = 'Hiring is turned off. The Owner can turn on "Let the crew hire" on the Board tab.'
const capText = (h: HiringState): string =>
  `The hire limit is reached (${activeHires(h)} of ${h.cap} managers hired this way). ` +
  'Remove one on the Board tab, or ask the Owner to raise the limit.'

export interface Outcome {
  ok: boolean
  message: string
  // A note for another agent (the requester hears the CEO's decision).
  notify?: { agentId: string; text: string }
}

// A manager's request. It is only recorded here; the CEO decides.
export function requestHire(
  h: HiringState,
  by: { id: string; name: string },
  raw: Partial<HireSpec>,
  why: string,
  now = Date.now()
): Outcome {
  if (!h.enabled) return { ok: false, message: OFF }
  if (h.requests.some((q) => q.byId === by.id))
    return { ok: false, message: 'You already have a request waiting for the CEO.' }
  if (h.requests.length >= MAX_REQUESTS)
    return { ok: false, message: 'Too many requests are waiting for the CEO; try again later.' }
  if (activeHires(h) >= h.cap) return { ok: false, message: capText(h) }
  const spec = cleanSpec(raw)
  if (typeof spec === 'string') return { ok: false, message: spec }
  const request: HireRequest = {
    ...spec,
    id: randomUUID().slice(0, 8),
    byId: by.id,
    by: by.name,
    why: clip(why, 400),
    ts: now
  }
  h.requests = [...h.requests, request]
  return {
    ok: true,
    message: 'Request sent to the CEO. You will get a note with the decision.',
    notify: {
      agentId: '', // filled in by the caller: the CEO's id
      text:
        `${by.name} asks you to hire a manager: ${spec.name} (${spec.role}, ${spec.team}). ` +
        `Reason: ${clip(why, 400) || 'none given'}. Request id ${request.id}. Approve only if the ` +
        'work is ongoing or no existing manager can do it; decline if someone idle could. ' +
        `Answer with the hire tool (request ${request.id}).`
    }
  }
}

export interface Decision {
  decision: 'approve' | 'decline'
  reason: string
  // A request's id; leave out for the CEO's own hire (then `spec` says who).
  request?: string
  spec?: Partial<HireSpec>
  // The CEO's own reason for hiring when there is no request.
  why?: string
}

// The CEO's answer. `create` makes the manager and returns its agent id (it may throw).
export async function decideHire(
  h: HiringState,
  d: Decision,
  create: (spec: HireSpec) => Promise<string>,
  now = Date.now()
): Promise<Outcome> {
  if (!h.enabled) return { ok: false, message: OFF }
  const request = d.request ? h.requests.find((q) => q.id === d.request) : undefined
  if (d.request && !request)
    return { ok: false, message: `There is no waiting request ${d.request}; check the id.` }
  const spec = cleanSpec(request ?? d.spec ?? {})
  if (typeof spec === 'string') return { ok: false, message: spec }
  const reason = clip(d.reason, 300) || 'no reason given'
  const record: Omit<HireRecord, 'agentId' | 'status'> = {
    ...spec,
    id: randomUUID().slice(0, 8),
    by: request?.by ?? 'CEO',
    byId: request?.byId ?? 'ceo',
    why: request?.why ?? clip(d.why, 400),
    reason,
    ts: now
  }
  const done = (status: HireRecord['status'], agentId: string | null): void => {
    h.requests = h.requests.filter((q) => q.id !== request?.id)
    h.hires = [{ ...record, agentId, status }, ...h.hires].slice(0, MAX_RECORDS)
  }
  const tell = (text: string): Outcome['notify'] =>
    request ? { agentId: request.byId, text } : undefined

  if (d.decision === 'decline') {
    done('declined', null)
    return {
      ok: true,
      message: `Declined${request ? ` ${request.by}'s request` : ''}.`,
      notify: tell(`The CEO declined your request to hire ${spec.name}: ${reason}`)
    }
  }
  if (activeHires(h) + (inFlight.get(h) ?? 0) >= h.cap) return { ok: false, message: capText(h) }
  let agentId: string
  inFlight.set(h, (inFlight.get(h) ?? 0) + 1)
  try {
    agentId = await create(spec)
  } catch (err) {
    return { ok: false, message: `Not hired: ${err instanceof Error ? err.message : String(err)}` }
  } finally {
    inFlight.set(h, (inFlight.get(h) ?? 1) - 1)
  }
  done('hired', agentId)
  return {
    ok: true,
    message: `Hired ${spec.name}. Hand them a first task with delegate.`,
    notify: tell(`The CEO approved your request: ${spec.name} (${spec.role}) has joined. ${reason}`)
  }
}

// The manager was removed (from the Hires list or by hand): it no longer counts against the cap.
export function markRemoved(h: HiringState, agentId: string): boolean {
  let found = false
  h.hires = h.hires.map((r) => {
    if (r.agentId !== agentId || r.status !== 'hired') return r
    found = true
    return { ...r, status: 'removed' }
  })
  return found
}
