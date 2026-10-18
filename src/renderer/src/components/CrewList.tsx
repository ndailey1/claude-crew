import { CEO_ID, type AgentInfo, type AgentSnapshot, type AwayState } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { activityOf } from './describe'
import { STATUS_LABEL } from './status'
import { CrewSpend } from './UsageBadge'

function Row({
  agent,
  palette,
  selected,
  sub,
  onClick,
  onDoubleClick
}: {
  agent: AgentInfo
  palette: Palette
  selected?: boolean
  sub?: boolean
  onClick?: () => void
  onDoubleClick?: () => void
}): React.JSX.Element {
  const activity = activityOf(agent)
  return (
    <button
      data-agent={agent.id}
      className={`crew-row status-${agent.status} ${selected ? 'selected' : ''} ${sub ? 'sub' : ''} ${agent.id === CEO_ID ? 'ceo-row' : ''}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      title={`${activity ? `${activity}\n` : ''}Double-click to follow on the map`}
    >
      <Avatar accent={agent.accent} look={lookOf(agent)} palette={palette} size={sub ? 24 : 32} />
      <span className="crew-meta">
        <span className="crew-name">{agent.name}</span>
        <span className="crew-status">
          <span className="dot" />
          {STATUS_LABEL[agent.status]}
          {!sub && (
            <span className="crew-team">
              {' '}
              · {agent.id === CEO_ID ? 'runs the crew' : agent.team}
            </span>
          )}
        </span>
        {agent.status !== 'idle' && activity && <span className="crew-activity">{activity}</span>}
      </span>
      {agent.queued > 0 && (
        <span className="crew-queued" title={`${agent.queued} request(s) queued`}>
          +{agent.queued}
        </span>
      )}
      {agent.status === 'waiting_approval' && <span className="crew-alert">!</span>}
    </button>
  )
}

interface Props {
  agents: AgentSnapshot[]
  selectedId: string | null
  palette: Palette
  away: AwayState
  // A click selects; a double-click also points the camera at that character.
  onSelect: (id: string, followId?: string) => void
  onAdd: () => void
  onImport: () => void
  // Whether the Owner is walking the office, and the switch for it.
  playing: boolean
  onWalk: () => void
}

// The roster: you (the Owner) first, then the CEO, then the managers with their staff.
export function CrewList({
  agents,
  selectedId,
  palette,
  away,
  onSelect,
  onAdd,
  onImport,
  playing,
  onWalk
}: Props): React.JSX.Element {
  const working = agents.filter((a) => a.agent.running).length
  return (
    <aside className="panel crew-panel">
      <header className="panel-head">
        <span>Crew</span>
        <span className="head-actions">
          <button className="ghost" onClick={onImport} title="Build a crew from a repository">
            Import
          </button>
          <button className="ghost" onClick={onAdd}>
            + Agent
          </button>
        </span>
      </header>
      <div className="crew-list">
        <button
          className={`crew-row owner-row ${playing ? 'on' : ''}`}
          onClick={onWalk}
          aria-pressed={playing}
          title={
            playing
              ? 'Stop walking the office'
              : 'Walk the office as yourself with the W A S D keys (P)'
          }
        >
          <Avatar accent={0} look="owner" palette={palette} size={32} />
          <span className="crew-meta">
            <span className="crew-name">You · Owner</span>
            <span className="crew-status">
              <span className="dot" />
              {playing ? 'Walking the office' : away.on ? 'Away' : 'In the office'}
            </span>
          </span>
        </button>
        {agents.map(({ agent, subagents, staff }) => (
          <div key={agent.id}>
            <Row
              agent={agent}
              palette={palette}
              selected={agent.id === selectedId}
              onClick={() => onSelect(agent.id)}
              onDoubleClick={() => onSelect(agent.id, agent.id)}
            />
            {[
              ...staff.map((p) => subagents.find((s) => s.id === p.id) ?? p),
              ...subagents.filter((s) => s.kind === 'contractor')
            ].map((s) => (
              <Row
                key={s.id}
                agent={s}
                palette={palette}
                sub
                onClick={() => onSelect(agent.id)}
                onDoubleClick={() => onSelect(agent.id, s.id)}
              />
            ))}
          </div>
        ))}
      </div>
      <footer className="panel-foot crew-foot">
        <span>
          <span className={`dot ${working ? 'on' : ''}`} /> {working} working
        </span>
        <CrewSpend agents={agents} />
        <span>{agents.length - working} idle</span>
      </footer>
    </aside>
  )
}
