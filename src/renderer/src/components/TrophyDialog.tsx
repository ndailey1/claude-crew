import type { AgentSnapshot } from '../../../shared/types'
import { levelOf, levelProgress, TROPHIES, xpForLevel, xpOf } from '../../../shared/progress'
import type { Palette } from '../world/palette'
import { lookOf } from '../world/sprites'
import { Avatar } from './Avatar'
import { Modal } from './Modal'

interface Props {
  // The crew, without Guide.
  crew: AgentSnapshot[]
  earned: string[]
  palette: Palette
  onClose: () => void
}

// The trophy shelf: what the crew has earned and what is still to win, and every teammate's
// level with how far they are to the next.
export function TrophyDialog({ crew, earned, palette, onClose }: Props): React.JSX.Element {
  const won = TROPHIES.filter((t) => earned.includes(t.id)).length
  return (
    <Modal label="Trophies and levels" onClose={onClose} closeOnBackdrop className="history">
      <header className="panel-head">
        <span>
          Trophies · {won} of {TROPHIES.length}
        </span>
      </header>
      <div className="modal-body history-body">
        <ul className="trophy-list">
          {TROPHIES.map((t) => {
            const has = earned.includes(t.id)
            return (
              <li key={t.id} className={`trophy ${has ? 'earned' : ''}`} data-trophy={t.id}>
                <span className="trophy-cup" aria-hidden>
                  {has ? '★' : '☆'}
                </span>
                <span>
                  <span className="trophy-name">{t.name}</span>
                  <span className="hint">
                    {' '}
                    — {t.how}
                    <span className="sr-only">{has ? ' (earned)' : ' (not yet)'}</span>
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
        <div className="config-label">Levels</div>
        <ul className="level-list">
          {crew.map((a) => {
            const xp = xpOf(a.usage.total)
            const level = levelOf(xp)
            return (
              <li key={a.agent.id} data-agent={a.agent.id}>
                <Avatar
                  accent={a.agent.accent}
                  look={lookOf(a.agent)}
                  skin={a.agent.skin}
                  palette={palette}
                  size={24}
                />
                <span className="level-who">
                  {a.agent.name}
                  <span className="hint"> · level {level}</span>
                </span>
                <span
                  className="meter"
                  title={`${xp} XP · level ${level + 1} at ${xpForLevel(level + 1)}`}
                >
                  <span style={{ width: `${levelProgress(xp) * 100}%` }} />
                </span>
              </li>
            )
          })}
        </ul>
        <p className="hint">
          Teammates earn 20 XP for each finished task, plus a little for the work in it. Trophies
          are kept on this computer, per crew.
        </p>
      </div>
      <footer className="panel-foot">
        <button onClick={onClose}>Close</button>
      </footer>
    </Modal>
  )
}
