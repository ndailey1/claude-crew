import type { AgentUsage, Usage } from '../../../shared/types'

export const usd = (n: number): string =>
  `$${n === 0 ? '0' : n < 0.01 ? n.toFixed(3) : n < 100 ? n.toFixed(2) : Math.round(n)}`

// Tooltip for every cost figure.
export const COST_HINT = 'Estimated cost of this work on your Claude plan'

export const tokens = (n: number): string =>
  n < 1000
    ? String(n)
    : n < 1_000_000
      ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
      : `${(n / 1_000_000).toFixed(1)}M`

export const totalTokens = (u: Usage): number =>
  u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens

const dayKey = (d = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// Today's tally, or nothing if the stored one belongs to an earlier day.
export const todayUsage = (u: AgentUsage): Usage | null => (u.day === dayKey() ? u.today : null)

export const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min}m ago` : `${Math.round(min / 60)}h ago`
}

export const clock = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
