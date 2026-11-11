import { useState } from 'react'
import type { AgentSnapshot } from '../../../shared/types'
import { Modal } from './Modal'

// The crew's work over the last 30 days: one bar per day (the ≈ $ of work, the same estimate
// the rest of the app shows), and a table of each teammate's share. Hover a bar for its day.

const DAYS = 30
const W = 720
const H = 200
const PAD = { top: 12, right: 8, bottom: 22, left: 44 }

const keyOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const label = (key: string): string =>
  new Date(`${key}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })
const money = (n: number): string => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`

interface Day {
  key: string
  usd: number
  tasks: number
}

function history(crew: AgentSnapshot[]): {
  days: Day[]
  people: { name: string; usd: number; tasks: number }[]
} {
  const keys: string[] = []
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    keys.push(keyOf(d))
  }
  const byDay = new Map(keys.map((k) => [k, { key: k, usd: 0, tasks: 0 }]))
  const people = crew.map((s) => {
    let usd = 0
    let tasks = 0
    const add = (day: string, u: number, t: number): void => {
      const d = byDay.get(day)
      if (!d) return
      d.usd += u
      d.tasks += t
      usd += u
      tasks += t
    }
    for (const d of s.usage.days ?? []) add(d.day, d.costUsd, d.tasks)
    add(s.usage.day, s.usage.today.costUsd, s.usage.today.tasks)
    return { name: s.agent.name, usd, tasks }
  })
  return {
    days: keys.map((k) => byDay.get(k)!),
    people: people.filter((p) => p.usd > 0 || p.tasks > 0).sort((a, b) => b.usd - a.usd)
  }
}

export function UsageHistory({
  crew,
  onClose
}: {
  crew: AgentSnapshot[]
  onClose: () => void
}): React.JSX.Element {
  const { days, people } = history(crew)
  const [hover, setHover] = useState<number | null>(null)
  const total = days.reduce((s, d) => s + d.usd, 0)
  const tasks = days.reduce((s, d) => s + d.tasks, 0)
  // A round top for the scale, so the gridlines fall on plain numbers.
  const peak = Math.max(...days.map((d) => d.usd), 0.01)
  const step =
    [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500].find((s) => s * 4 >= peak) ?? 1000
  const top = step * 4
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const slot = plotW / DAYS
  const barW = Math.max(2, slot - 2)
  const y = (v: number): number => PAD.top + plotH - (v / top) * plotH
  // A bar with its data end (the top) rounded and its foot square on the baseline.
  const bar = (x: number, h: number): string => {
    const r = Math.min(4, barW / 2, h)
    const base = PAD.top + plotH
    return `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + barW - r}Q${x + barW},${base - h} ${x + barW},${base - h + r}V${base}Z`
  }
  const shown = hover === null ? null : days[hover]

  return (
    <Modal label="Usage history" onClose={onClose} closeOnBackdrop className="usage-history">
      <header className="panel-head">
        <span>Usage · last {DAYS} days</span>
      </header>
      <div className="modal-body">
        <p className="usage-total">
          <strong>≈ {money(total)}</strong> of work · {tasks} task{tasks === 1 ? '' : 's'}
          <span className="hint">
            {' '}
            An estimate of what the work would cost at API prices; on a Claude plan it comes out of
            your allowance instead.
          </span>
        </p>
        <div className="usage-chart">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`≈ $ of work per day, last ${DAYS} days`}
          >
            {[1, 2, 3, 4].map((i) => (
              <g key={i}>
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={y(step * i)}
                  y2={y(step * i)}
                  className="grid"
                />
                <text x={PAD.left - 6} y={y(step * i) + 4} className="axis" textAnchor="end">
                  {money(step * i)}
                </text>
              </g>
            ))}
            <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="baseline" />
            {days.map((d, i) => {
              const x = PAD.left + i * slot + 1
              const h = (d.usd / top) * plotH
              return (
                <g key={d.key}>
                  {h > 0 && (
                    <path d={bar(x, Math.max(h, 1))} className={`bar ${hover === i ? 'on' : ''}`} />
                  )}
                  {(i % 5 === 4 || i === DAYS - 1) && (
                    <text x={x + barW / 2} y={H - 6} className="axis" textAnchor="middle">
                      {label(d.key)}
                    </text>
                  )}
                  <rect
                    x={PAD.left + i * slot}
                    y={PAD.top}
                    width={slot}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  />
                </g>
              )
            })}
          </svg>
          {shown && hover !== null && (
            <div
              className="usage-tip"
              style={{ left: `${((PAD.left + hover * slot + slot / 2) / W) * 100}%` }}
            >
              <strong>{label(shown.key)}</strong>
              <span>≈ {money(shown.usd)}</span>
              <span>
                {shown.tasks} task{shown.tasks === 1 ? '' : 's'}
              </span>
            </div>
          )}
        </div>
        <table className="usage-table">
          <thead>
            <tr>
              <th>Teammate</th>
              <th>≈ $ of work</th>
              <th>Tasks</th>
            </tr>
          </thead>
          <tbody>
            {people.length === 0 && (
              <tr>
                <td colSpan={3} className="hint">
                  No work in the last {DAYS} days yet.
                </td>
              </tr>
            )}
            {people.map((p) => (
              <tr key={p.name}>
                <td>{p.name}</td>
                <td>{money(p.usd)}</td>
                <td>{p.tasks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="panel-foot">
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}
