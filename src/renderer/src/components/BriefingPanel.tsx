import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Briefing } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'

interface Props {
  briefing: Briefing | null
  palette: Palette
  tabs: React.ReactNode
}

const STATUS = { waiting: 'Waiting', speaking: 'Speaking…', done: 'Reported' }

export function BriefingPanel({ briefing, palette, tabs }: Props): React.JSX.Element {
  const running = !!briefing && !briefing.finishedAt
  const when = briefing
    ? new Date(briefing.startedAt).toLocaleString([], {
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit'
      })
    : null

  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="briefing-head">
        <div>
          <div className="comms-name">Daily briefing</div>
          <div className="comms-role">
            {running
              ? 'In progress — the crew is in the Briefing room'
              : when
                ? `Last: ${when}`
                : 'No briefing yet'}
          </div>
        </div>
        <button
          className="primary"
          disabled={running}
          onClick={() => void window.api.startBriefing()}
        >
          {running ? 'Running…' : 'Start briefing'}
        </button>
      </div>
      <div className="feed">
        {!briefing && (
          <p className="hint">
            Everyone gathers in the Briefing room and reports what they did, what&apos;s in progress
            and what they need from you. Idle agents write their own update; busy ones report their
            current task.
          </p>
        )}
        {briefing?.updates.map((u) => (
          <div key={u.agentId} className={`briefing-update ${u.status}`}>
            <div className="briefing-who">
              <Avatar accent={u.accent} look={u.look ?? 'staff'} palette={palette} size={28} />
              <span className="crew-name">{u.name}</span>
              <span className="briefing-status">{STATUS[u.status]}</span>
            </div>
            {u.text && (
              <div className="prose">
                <Markdown remarkPlugins={[remarkGfm]}>{u.text}</Markdown>
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  )
}
