import type { Schedule } from './types'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// When a schedule next runs after a moment (both in ms since the epoch, in local time).
export function nextRun(s: Schedule, after: number): number {
  if (s.repeat === 'hours') return after + s.hours * 3_600_000
  const [h, m] = s.time.split(':').map(Number)
  const d = new Date(after)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= after) d.setDate(d.getDate() + 1)
  // setDate keeps the time of day across a clock change.
  for (let i = 0; i < 7; i++) {
    const day = d.getDay()
    const fits =
      s.repeat === 'day' ||
      (s.repeat === 'weekday' && day >= 1 && day <= 5) ||
      (s.repeat === 'week' && day === s.day)
    if (fits) break
    d.setDate(d.getDate() + 1)
  }
  return d.getTime()
}

// Due once its next run after the last one (or after it was made) has come. However many runs
// were missed while the app was closed, it runs once.
export const isDue = (s: Schedule, now: number): boolean =>
  s.enabled && nextRun(s, s.lastRun ?? s.createdAt) <= now

export function describeRepeat(s: Schedule): string {
  if (s.repeat === 'hours') return s.hours === 1 ? 'Every hour' : `Every ${s.hours} hours`
  const when =
    s.repeat === 'day'
      ? 'Every day'
      : s.repeat === 'weekday'
        ? 'Every weekday'
        : `Every ${DAYS[s.day]}`
  return `${when} at ${s.time}`
}
