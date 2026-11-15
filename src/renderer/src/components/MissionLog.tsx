import { CEO_ID, GUIDE_ID, type AgentSnapshot, type LogEntry } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { Modal } from './Modal'

// The managers' work on one board: what is queued, being worked on, waiting for the Owner, and
// what finished or failed in the last day. A card opens that teammate's Comms.

interface Card {
  key: string
  agent: AgentSnapshot['agent']
  text: string
  ts: number
  from?: string
  note?: string
}

type Column = 'next' | 'working' | 'you' | 'done' | 'failed'
const COLUMNS: { id: Column; title: string; empty: string }[] = [
  { id: 'next', title: 'Up next', empty: 'Nothing queued' },
  { id: 'working', title: 'Working', empty: 'Nobody is working' },
  { id: 'you', title: 'Needs you', empty: 'Nothing waiting for you' },
  { id: 'done', title: 'Done today', empty: 'Nothing finished yet today' },
  { id: 'failed', title: 'Failed today', empty: 'No failures today' }
]
const DAY = 24 * 60 * 60 * 1000
const LIMIT = 30

const firstLine = (text: string): string => {
  const line = text.split('\n').find((l) => l.trim()) ?? ''
  return line.length > 140 ? `${line.slice(0, 140).trim()}…` : line
}

function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min}m ago` : `${Math.round(min / 60)}h ago`
}

// The tasks in a log, each with how it ended (null while it hasn't).
function tasksOf(
  log: LogEntry[]
): { task: Extract<LogEntry, { kind: 'task' }>; ok: boolean | null; endTs: number }[] {
  const out: { task: Extract<LogEntry, { kind: 'task' }>; ok: boolean | null; endTs: number }[] = []
  for (const e of log) {
    if (e.kind === 'task') out.push({ task: e, ok: null, endTs: e.ts })
    else if (e.kind === 'result' && out.length && out[out.length - 1].ok === null) {
      out[out.length - 1].ok = e.result.ok
      out[out.length - 1].endTs = e.ts
    }
  }
  return out
}

// The board is for work, not chat: of the CEO's tasks only those started from the to-do list or
// a schedule count (not its replies to the Owner's messages or to managers' reports), and none
// of Guide's.
const isWork = (agentId: string, from?: string): boolean =>
  agentId === CEO_ID ? from === 'To-do' || from === 'Schedule' : agentId !== GUIDE_ID

function columnsOf(crew: AgentSnapshot[], now = Date.now()): Record<Column, Card[]> {
  const cols: Record<Column, Card[]> = { next: [], working: [], you: [], done: [], failed: [] }
  for (const snap of crew) {
    const { agent } = snap
    for (const q of snap.queue ?? [])
      if (isWork(agent.id, q.from))
        cols.next.push({ key: `q:${agent.id}:${q.id}`, agent, text: q.text, ts: now, from: q.from })
    const tasks = tasksOf(snap.log)
    const current = tasks[tasks.length - 1]
    if (agent.running && current && current.ok === null) {
      const card = {
        key: `c:${agent.id}:${current.task.ts}`,
        agent,
        text: current.task.text,
        ts: current.task.ts,
        from: current.task.from,
        note: agent.activity
      }
      // Whatever waits for the Owner shows, chat or not.
      if (agent.status === 'waiting_approval') cols.you.push(card)
      else if (isWork(agent.id, card.from)) cols.working.push(card)
    }
    for (const t of tasks)
      if (t.ok !== null && now - t.endTs < DAY && isWork(agent.id, t.task.from))
        (t.ok ? cols.done : cols.failed).push({
          key: `t:${agent.id}:${t.task.ts}`,
          agent,
          text: t.task.text,
          ts: t.endTs,
          from: t.task.from
        })
  }
  for (const id of ['done', 'failed'] as const)
    cols[id] = cols[id].sort((a, b) => b.ts - a.ts).slice(0, LIMIT)
  return cols
}

interface Props {
  crew: AgentSnapshot[]
  palette: Palette
  onOpen: (agentId: string) => void
  onClose: () => void
}

export function MissionLog({ crew, palette, onOpen, onClose }: Props): React.JSX.Element {
  const cols = columnsOf(crew)
  return (
    <Modal label="Mission log" onClose={onClose} closeOnBackdrop className="mission">
      <header className="panel-head">
        <span>Mission log</span>
      </header>
      <div className="mission-board">
        {COLUMNS.map((col) => (
          <section key={col.id} className={`mission-col mission-${col.id}`}>
            <h3>
              {col.title} <span className="hint">{cols[col.id].length}</span>
            </h3>
            {cols[col.id].length === 0 && <p className="hint">{col.empty}</p>}
            {cols[col.id].map((c) => (
              <button
                key={c.key}
                className="mission-card"
                onClick={() => {
                  onOpen(c.agent.id)
                  onClose()
                }}
                title={`Open ${c.agent.name}'s Comms`}
              >
                <span className="mission-who">
                  <Avatar
                    accent={c.agent.accent}
                    look={lookOf(c.agent)}
                    skin={c.agent.skin}
                    palette={palette}
                    size={18}
                  />
                  {c.agent.name}
                  {col.id !== 'next' && <span className="hint">{ago(c.ts)}</span>}
                </span>
                <span className="mission-text">{firstLine(c.text)}</span>
                {(c.from || c.note) && (
                  <span className="hint">
                    {[c.from && `from ${c.from}`, c.note].filter(Boolean).join(' · ')}
                  </span>
                )}
              </button>
            ))}
          </section>
        ))}
      </div>
      <footer className="panel-foot">
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}
