import type {
  AgentSnapshot,
  BoardState,
  HandoffEvent,
  HiringState,
  Todo
} from '../../../shared/types'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { HandoffList } from './HandoffList'
import { HiresList } from './HiresList'
import { RequestList } from './RequestList'
import { TodoList } from './TodoList'
import { overlapText, useDetails } from './details'

interface Props {
  board: BoardState
  handoffs: HandoffEvent[]
  hiring: HiringState
  todos: Todo[]
  crew: AgentSnapshot[]
  palette: Palette
  tabs: React.ReactNode
  // Opens the Mission log (the managers' work across the crew).
  onMissions: () => void
  // Opens the usage history (the last 30 days).
  onUsage: () => void
}

const label = (r: string): string =>
  r.startsWith('branch:') ? `branch ${r.slice(7)}` : r.startsWith('pr:') ? `PR #${r.slice(3)}` : r

function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min}m ago` : `${Math.round(min / 60)}h ago`
}

export function BoardPanel({
  board,
  handoffs,
  hiring,
  todos,
  crew,
  palette,
  tabs,
  onMissions,
  onUsage
}: Props): React.JSX.Element {
  const waiting = todos.filter((t) => t.status !== 'done').length
  const conflicts = board.conflicts.slice(0, 10)
  // Off: no branch names, file lists or paths; who overlaps with whom is said in a sentence.
  const details = useDetails()
  const nameOf = (id: string): string =>
    crew.find((c) => c.agent.id === id)?.agent.name ?? 'a teammate'
  return (
    <aside className="panel comms-panel">
      <header className="panel-head">{tabs}</header>
      <div className="briefing-head">
        <div>
          <div className="comms-name">Work board</div>
          <div className="comms-role">
            {details
              ? `${board.claims.length} claim${board.claims.length === 1 ? '' : 's'} · ${conflicts.length} recent conflict${conflicts.length === 1 ? '' : 's'}`
              : `${conflicts.length || 'No'} recent overlap${conflicts.length === 1 ? '' : 's'}`}
          </div>
        </div>
        <button
          onClick={onMissions}
          title="The managers' work and to-do items: queued, working, waiting for you, done"
        >
          Mission log
        </button>
        <button
          onClick={onUsage}
          title="The crew's work over the last 30 days, day by day and by teammate"
        >
          Usage
        </button>
      </div>
      <div className="feed">
        <section className="board-todo" aria-label="To-do list">
          <div className="briefing-who">
            <span className="crew-name">To-do</span>
            <span className="briefing-status">
              {waiting} to do · the CEO hands each one out when you start it
            </span>
          </div>
          <TodoList
            todos={todos}
            crew={crew}
            empty="Nothing to do later yet. Send an idea here with Add to to-do under any message box, or use + To-do on something a teammate said; teammates add fixes and improvements they notice."
          />
        </section>
        <RequestList requests={board.requests ?? []} crew={crew} />
        <HiresList hiring={hiring} />
        <HandoffList handoffs={handoffs} crew={crew} />
        {conflicts.map((c) => (
          <div key={c.id} className="briefing-update speaking">
            <div className="briefing-who">
              <span className="crew-name">{details ? 'Conflict' : 'Overlap'}</span>
              <span className="briefing-status">{ago(c.ts)}</span>
            </div>
            <div className="prose">{details ? c.text : overlapText(c, nameOf)}</div>
          </div>
        ))}
        {crew.map(({ agent }) => {
          const claims = board.claims.filter((c) => c.agentId === agent.id)
          const touches = board.touches.filter((t) => t.agentId === agent.id).slice(-5)
          const post = board.posts.find((p) => p.agentId === agent.id)
          const branch = board.branches[agent.id]
          // Files and folders, as opposed to a whole copy or a review request.
          const files = claims.filter((c) => !/^(branch|pr):/i.test(c.resource)).length
          if (!claims.length && !touches.length && !post) return null
          if (!details && !post && !files) return null
          return (
            <div key={agent.id} className="briefing-update done">
              <div className="briefing-who">
                <Avatar
                  accent={agent.accent}
                  look={lookOf(agent)}
                  palette={palette}
                  skin={agent.skin}
                  size={28}
                />
                <span className="crew-name">{agent.name}</span>
                {details && branch && <span className="briefing-status mono">{branch}</span>}
              </div>
              <div className="prose">
                {post && (
                  <p>
                    {post.summary} <span className="hint">({ago(post.ts)})</span>
                  </p>
                )}
                {details && claims.length > 0 && (
                  <p>Claimed: {claims.map((c) => label(c.resource)).join(', ')}</p>
                )}
                {details && touches.length > 0 && (
                  <p>Edited: {touches.map((t) => t.path).join(', ')}</p>
                )}
                {!details && files > 0 && (
                  <p>
                    Working on {files} file{files === 1 ? '' : 's'}
                  </p>
                )}
              </div>
            </div>
          )
        })}
        {!conflicts.length &&
          !board.claims.length &&
          !board.posts.length &&
          !board.touches.length && (
            <p className="hint">
              Teammates post what they&apos;re working on here and say which files they&apos;re
              changing. If two of them reach for the same thing, a warning appears here and both are
              told before their next step.
            </p>
          )}
      </div>
    </aside>
  )
}
