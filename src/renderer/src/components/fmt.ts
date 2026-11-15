import type { AgentUsage, Effort, Usage } from '../../../shared/types'
import { plainMessage } from '../../../shared/plain'

export const usd = (n: number): string =>
  `$${n === 0 ? '0' : n < 0.01 ? n.toFixed(3) : n < 100 ? n.toFixed(2) : Math.round(n)}`

// Tooltip for every cost figure.
export const COST_HINT =
  "An estimate of what this work would cost by the hour. It's covered by your plan."

// Every cost figure reads "≈ $0.12 of work": an estimate, never a bill.
export const work = (n: number): string => `≈ ${usd(n)} of work`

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

// An error as the main process raised it, without Electron's "Error invoking remote method"
// wrapper or a leading "Error:", and with the refusals that speak git put in the app's words.
export const errorText = (err: unknown): string =>
  plainMessage(
    (err instanceof Error ? err.message : String(err))
      .replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      .replace(/^Error: /, '')
  ).say

// An effort level as the picker names it.
export const effortLabel = (level: Effort): string =>
  level === 'xhigh' ? 'Very high' : level[0].toUpperCase() + level.slice(1)

export function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min}m ago` : `${Math.round(min / 60)}h ago`
}

export const clock = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// "Show in folder", or the Mac's own name for it.
export const SHOW_IN_FOLDER = window.api.platform === 'darwin' ? 'Open in Finder' : 'Show in folder'
