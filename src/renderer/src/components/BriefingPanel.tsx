import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Briefing } from '../../../shared/types'
import type { Palette } from '../world/palette'
import { Avatar } from './Avatar'
import { Clamp } from './Clamp'

interface Props {
  briefing: Briefing | null
  palette: Palette
  tabs: React.ReactNode
  // Whether it runs by itself once a day.
  auto: boolean
}

const STATUS = { waiting: 'Waiting', speaking: 'Speaking…', done: 'Reported' }

export function BriefingPanel({ briefing, palette, tabs, auto }: Props): React.JSX.Element {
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
          <label
            className="briefing-auto"
            title="From 8 am, the first time the app is open each day, if your crew did anything since the last briefing"
          >
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => void window.api.setAutoBriefing(e.target.checked)}
            />
            Runs by itself every morning
          </label>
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
            Everyone gathers in the Briefing room. Each manager reports what they did, what&apos;s
            in progress and what they need from you; then your CEO sums it all up. Busy managers
            report their current task.
          </p>
        )}
        {briefing?.headline && (
          <div className={`briefing-update headline ${briefing.headline.status}`}>
            <div className="briefing-who">
              <Avatar accent={0} look="ceo" palette={palette} size={28} />
              <span className="crew-name">{briefing.headline.name}</span>
              <span className="briefing-status">
                {briefing.headline.status === 'done'
                  ? 'Summary for you'
                  : briefing.headline.status === 'speaking'
                    ? 'Summing up…'
                    : 'Listening'}
              </span>
            </div>
            {briefing.headline.text && (
              <div className="prose">
                <Markdown remarkPlugins={[remarkGfm]}>{briefing.headline.text}</Markdown>
              </div>
            )}
          </div>
        )}
        {briefing?.updates.map((u) => (
          <div key={u.agentId} className={`briefing-update ${u.status}`}>
            <div className="briefing-who">
              <Avatar
                accent={u.accent}
                look={u.look ?? 'staff'}
                skin={u.skin}
                palette={palette}
                size={28}
              />
              <span className="crew-name">{u.name}</span>
              <span className="briefing-status">{STATUS[u.status]}</span>
            </div>
            {u.text && (
              <Clamp lines={3} className="prose">
                <Markdown remarkPlugins={[remarkGfm]}>{u.text}</Markdown>
              </Clamp>
            )}
          </div>
        ))}
      </div>
    </aside>
  )
}
