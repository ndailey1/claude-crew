import { useState } from 'react'
import {
  CEO_ID,
  GUIDE_ID,
  TEAMS,
  type AgentInfo,
  type AgentSnapshot,
  type AwayState
} from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { activityOf } from './describe'
import { progress, stateOf } from './status'
import { levelOf, TROPHIES, xpOf } from '../../../shared/progress'
import { CrewSpend } from './UsageBadge'

function Row({
  agent,
  palette,
  selected,
  sub,
  steps,
  level,
  onClick,
  onDoubleClick
}: {
  // Shown after the name (the CEO and managers have one).
  level?: number
  agent: AgentInfo
  // How far their checklist is ("2/5"), while there is one to follow.
  steps?: string | null
  palette: Palette
  selected?: boolean
  sub?: boolean
  onClick?: () => void
  onDoubleClick?: () => void
}): React.JSX.Element {
  const activity = activityOf(agent)
  const state = stateOf(agent)
  return (
    <button
      data-agent={agent.id}
      className={`crew-row status-${state.key} ${selected ? 'selected' : ''} ${sub ? 'sub' : ''} ${agent.id === CEO_ID ? 'ceo-row' : ''}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      title={`${agent.name} · ${state.label}\n${activity ? `${activity}\n` : ''}Double-click to follow on the map`}
    >
      <Avatar
        accent={agent.accent}
        look={lookOf(agent)}
        palette={palette}
        skin={agent.skin}
        size={sub ? 24 : 32}
      />
      <span className="crew-meta">
        <span className="crew-name">{agent.name}</span>
        <span className="crew-status">
          <span className="dot" />
          {state.label}
          {!sub && (
            <span className="crew-team">
              {' '}
              ·{' '}
              {agent.id === CEO_ID
                ? 'runs the crew'
                : agent.id === GUIDE_ID
                  ? 'ask me anything'
                  : (TEAMS.find((t) => t.id === agent.team)?.name ?? agent.team)}
            </span>
          )}
        </span>
        {(agent.status !== 'idle' || state.key !== 'idle') && activity && (
          <span className="crew-activity">{activity}</span>
        )}
      </span>
      {level !== undefined && (
        <span className="crew-level" title={`Level ${level}: levels come from finished tasks`}>
          Lv {level}
        </span>
      )}
      {steps && (
        <span className="crew-steps" title={`Steps done: ${steps.replace('/', ' of ')}`}>
          {steps}
        </span>
      )}
      {agent.queued > 0 && (
        <span
          className="crew-queued"
          title={`${agent.queued} request${agent.queued === 1 ? '' : 's'} waiting`}
        >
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
  // How many trophies the crew has earned, and the way to the shelf.
  trophies: number
  onTrophies: () => void
  // The tour points at things in the full bar, so it is shown whole while the tour runs.
  touring: boolean
}

// Managers whose staff are folded away in the roster; remembered on this computer.
const COLLAPSED_KEY = 'crew.collapsed'
function loadCollapsed(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

// Whether the whole bar is collapsed to a strip of faces; remembered on this computer.
const NARROW_KEY = 'crew.narrow'
function loadNarrow(): boolean {
  try {
    return localStorage.getItem(NARROW_KEY) === '1'
  } catch {
    return false
  }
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
  onWalk,
  trophies,
  onTrophies,
  touring
}: Props): React.JSX.Element {
  const working = agents.filter((a) => a.agent.running).length
  const [narrowPref, setNarrow] = useState(loadNarrow)
  const narrow = narrowPref && !touring
  const toggleNarrow = (): void => {
    try {
      localStorage.setItem(NARROW_KEY, narrow ? '0' : '1')
    } catch {
      // storage unavailable; the bar just won't stay collapsed
    }
    setNarrow(!narrow)
  }
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed)
  const toggle = (id: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
      } catch {
        // storage unavailable; the fold just won't persist
      }
      return next
    })
  return (
    <aside className={`panel crew-panel ${narrow ? 'narrow' : ''}`}>
      <header className="panel-head">
        <span>Crew</span>
        <button
          type="button"
          className="ghost crew-narrow"
          onClick={toggleNarrow}
          aria-expanded={!narrow}
          aria-label={narrow ? 'Expand the crew bar' : 'Collapse the crew bar'}
          title={narrow ? 'Expand the crew bar' : 'Collapse the crew bar to a strip of faces'}
        >
          {narrow ? '»' : '«'}
        </button>
        <span className="head-actions">
          <button className="ghost" onClick={onImport} title="Build a crew from a folder of code">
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
              : 'Walk the office as yourself with the arrow keys (P)'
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
        {agents.map(({ agent, subagents, staff, checklist, usage }) => {
          const members = [
            ...staff.map((p) => subagents.find((s) => s.id === p.id) ?? p),
            ...subagents.filter((s) => s.kind === 'contractor')
          ]
          // The strip shows every face, so nobody who needs you is folded out of sight.
          const folded = !narrow && members.length > 0 && collapsed.has(agent.id)
          const needsYou = members.some((m) => m.status === 'waiting_approval')
          return (
            <div key={agent.id} className={`crew-group ${members.length ? 'has-staff' : ''}`}>
              <Row
                agent={agent}
                steps={progress(checklist, agent.running)}
                level={agent.id === GUIDE_ID ? undefined : levelOf(xpOf(usage.total))}
                palette={palette}
                selected={agent.id === selectedId}
                onClick={() => onSelect(agent.id)}
                onDoubleClick={() => onSelect(agent.id, agent.id)}
              />
              {members.length > 0 && !narrow && (
                <button
                  type="button"
                  className={`crew-toggle ${folded && needsYou ? 'alert' : ''}`}
                  onClick={() => toggle(agent.id)}
                  aria-expanded={!folded}
                  aria-label={folded ? `Show ${agent.name}'s staff` : `Hide ${agent.name}'s staff`}
                  title={folded ? `Show ${members.length} staff` : 'Hide staff'}
                >
                  {folded ? `▸ ${members.length}${needsYou ? ' !' : ''}` : '▾'}
                </button>
              )}
              {!folded &&
                members.map((s) => (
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
          )
        })}
      </div>
      <footer className="panel-foot crew-foot">
        <span>
          <span className={`dot ${working ? 'on' : ''}`} /> {working} working
        </span>
        <CrewSpend agents={agents} />
        <span>{agents.length - working} idle</span>
        <button
          className="link trophy-button"
          onClick={onTrophies}
          title="Trophies the crew has earned, and everyone's level"
        >
          ★ {trophies}/{TROPHIES.length}
        </button>
      </footer>
    </aside>
  )
}
