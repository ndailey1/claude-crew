import type { AgentInfo, AgentStatus } from '../../../shared/types'

const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  running_tool: 'Running tool',
  waiting_approval: 'Needs approval',
  done: 'Done',
  failed: 'Failed'
}

// 10x10 pixel sprite: . empty, # body, o eye, = mouth
const SPRITE = [
  '....##....',
  '....##....',
  '.########.',
  '.#oo##oo#.',
  '.#oo##oo#.',
  '.########.',
  '.##====##.',
  '.########.',
  '..#....#..',
  '.##....##.'
]

function Sprite(): React.JSX.Element {
  return (
    <svg className="sprite" viewBox="0 0 10 10" shapeRendering="crispEdges" aria-hidden>
      {SPRITE.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === '.' ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              className={`px-${c === '#' ? 'body' : c === 'o' ? 'eye' : 'mouth'}`}
            />
          )
        )
      )}
    </svg>
  )
}

interface Props {
  agent: AgentInfo
  busy: boolean
  onPickWorkdir: () => void
  onOpenWorkdir: () => void
  onReset: () => void
}

export function AgentCard({
  agent,
  busy,
  onPickWorkdir,
  onOpenWorkdir,
  onReset
}: Props): React.JSX.Element {
  return (
    <section className={`agent-card status-${agent.status}`}>
      <div className="agent-head">
        <div className="sprite-frame">
          <Sprite />
        </div>
        <div>
          <h2>{agent.name}</h2>
          <div className="role">{agent.role}</div>
        </div>
      </div>

      <div className="status-row">
        <span className="status-pill">
          <span className="dot" />
          {STATUS_LABEL[agent.status]}
        </span>
      </div>
      <div className="activity" title={agent.activity}>
        {agent.activity}
      </div>

      <dl className="meta">
        <dt>Workdir</dt>
        <dd>
          <button className="link mono" onClick={onOpenWorkdir} title="Open in Finder">
            {agent.workdir}
          </button>
        </dd>
        <dt>Model</dt>
        <dd className="mono">{agent.model ?? '—'}</dd>
        <dt>Session</dt>
        <dd className="mono">{agent.sessionId ? agent.sessionId.slice(0, 8) : 'new'}</dd>
      </dl>

      <div className="card-actions">
        <button onClick={onPickWorkdir} disabled={busy}>
          Change workdir
        </button>
        <button onClick={onReset} disabled={busy}>
          New session
        </button>
      </div>
    </section>
  )
}
