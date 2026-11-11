import { useEffect, useState } from 'react'
import { describeRepeat, nextRun } from '../../../shared/schedule'
import type { Repeat, Schedule } from '../../../shared/types'
import { errorText } from './fmt'

const REPEATS: { id: Repeat; label: string }[] = [
  { id: 'day', label: 'Every day' },
  { id: 'weekday', label: 'Every weekday' },
  { id: 'week', label: 'Every week' },
  { id: 'hours', label: 'Every few hours' }
]
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const when = (ts: number): string =>
  new Date(ts).toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })

interface Props {
  agentId: string
  name: string
  // This teammate's schedules.
  schedules: Schedule[]
  // Their queue is on hold: a due schedule waits for it.
  paused?: boolean
}

// Requests the app sends this teammate by itself, again and again: the list, and a form to add
// one. Each is sent as if the Owner had typed it, so approvals work as usual.
export function ScheduleCard({ agentId, name, schedules, paused }: Props): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const [repeat, setRepeat] = useState<Repeat>('weekday')
  const [time, setTime] = useState('09:00')
  const [day, setDay] = useState(1)
  const [hours, setHours] = useState(4)
  const [error, setError] = useState<string | null>(null)
  // The time, looked at again every half minute, to tell a due schedule from a coming one.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const attempt = (run: () => Promise<unknown>): void => {
    setError(null)
    run().catch((err) => setError(errorText(err)))
  }

  return (
    <>
      {schedules.length === 0 && (
        <p className="hint">
          Nothing scheduled. Add a request below and {name} gets it by itself, again and again,
          while the app is open.
        </p>
      )}
      <ul className="schedule-list">
        {schedules.map((s) => (
          <li key={s.id} className={s.enabled ? '' : 'off'}>
            <div className="schedule-when">
              {describeRepeat(s)}
              <span className="hint">
                {!s.enabled
                  ? ' · switched off'
                  : nextRun(s, s.lastRun ?? s.createdAt) <= now
                    ? paused
                      ? ` · due now, waiting until ${name}'s queue is resumed`
                      : ' · due now'
                    : ` · next ${when(nextRun(s, s.lastRun ?? s.createdAt))}`}
              </span>
            </div>
            <div className="schedule-prompt">{s.prompt}</div>
            <div className="schedule-actions">
              <label>
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={(e) =>
                    attempt(() => window.api.schedules.save({ ...s, enabled: e.target.checked }))
                  }
                />
                On
              </label>
              <button
                type="button"
                className="link"
                onClick={() => attempt(() => window.api.schedules.run(s.id))}
                title="Send it now, without changing when it next runs by itself"
              >
                Run now
              </button>
              <button
                type="button"
                className="link"
                onClick={() => attempt(() => window.api.schedules.remove(s.id))}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="config-label">Add a schedule</div>
      <textarea
        rows={2}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={`What should ${name} do each time? e.g. "Check for failing tests and fix them"`}
        aria-label="What to do each time"
      />
      <div className="schedule-form">
        <select
          value={repeat}
          onChange={(e) => setRepeat(e.target.value as Repeat)}
          aria-label="How often"
        >
          {REPEATS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        {repeat === 'week' && (
          <select value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label="Day">
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                on {d}
              </option>
            ))}
          </select>
        )}
        {repeat === 'hours' ? (
          <label className="schedule-hours">
            every
            <input
              type="number"
              min={1}
              max={168}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              aria-label="Hours between runs"
            />
            hours
          </label>
        ) : (
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-label="Time of day"
          />
        )}
        <button
          type="button"
          className="primary"
          disabled={!prompt.trim()}
          onClick={() =>
            attempt(async () => {
              await window.api.schedules.save({ agentId, prompt, repeat, time, day, hours })
              setPrompt('')
            })
          }
        >
          Add
        </button>
      </div>
      {error && <div className="composer-error">{error}</div>}
      <p className="hint">
        Sent as if you had typed it, so anything risky still asks you (or follows your approval
        rules while you are Away). A run missed while the app was closed is sent once when it opens;
        a paused queue keeps it waiting.
      </p>
    </>
  )
}
