// Scheduled requests. First the rules of when one is due (src/shared/schedule.ts), without the
// app. Then the app, without any Claude calls: the Schedule card adds, switches off and deletes
// schedules, they are kept in the crew's runtime.json, a removed teammate's go with it, and a
// due schedule for a teammate whose queue is paused keeps waiting.
// With LIVE=1 (one tiny task on your Claude plan), a schedule that came due while the app was
// closed is sent once when it opens, marked as coming from the schedule.
// Runs against a throwaway userData.
// Usage: SCHEDULE_TMP=<scratch dir> [LIVE=1] npx tsx scripts/schedule-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describeRepeat, isDue, nextRun } from '../src/shared/schedule'
import type { CrewSnapshot, Schedule } from '../src/shared/types'

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

// ---- 1. When a schedule is due ----
const base = (over: Partial<Schedule>): Schedule => ({
  id: 's',
  agentId: 'engineer',
  prompt: 'Do the thing',
  repeat: 'day',
  time: '09:00',
  day: 3,
  hours: 4,
  enabled: true,
  createdAt: 0,
  lastRun: null,
  ...over
})
// A Monday, and times in that week, on this computer's clock.
const monday = new Date(2026, 0, 5)
while (monday.getDay() !== 1) monday.setDate(monday.getDate() + 1)
const at = (dayOffset: number, h: number, m = 0): number =>
  new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + dayOffset, h, m).getTime()
check('daily: later today', nextRun(base({}), at(0, 8)) === at(0, 9))
check('daily: at the time itself, tomorrow', nextRun(base({}), at(0, 9)) === at(1, 9))
check('daily: after the time, tomorrow', nextRun(base({}), at(0, 10)) === at(1, 9))
check(
  'weekdays: Friday afternoon goes to Monday',
  nextRun(base({ repeat: 'weekday' }), at(4, 10)) === at(7, 9)
)
check(
  'weekdays: Saturday goes to Monday',
  nextRun(base({ repeat: 'weekday' }), at(5, 8)) === at(7, 9)
)
check(
  'weekly: its day this week',
  nextRun(base({ repeat: 'week', day: 3 }), at(0, 12)) === at(2, 9)
)
check(
  'weekly: after it, next week',
  nextRun(base({ repeat: 'week', day: 3 }), at(2, 10)) === at(9, 9)
)
check(
  'hours: that many hours on',
  nextRun(base({ repeat: 'hours', hours: 4 }), at(0, 8)) === at(0, 12)
)
check('due: once its time has come', isDue(base({ createdAt: at(0, 8) }), at(0, 9)))
check('due: not before', !isDue(base({ createdAt: at(0, 8) }), at(0, 8, 59)))
check('due: not again after it ran', !isDue(base({ lastRun: at(0, 9) }), at(0, 9, 1)))
check('due: once, however many were missed', isDue(base({ lastRun: at(0, 9) }), at(3, 12)))
check('due: never while switched off', !isDue(base({ createdAt: 0, enabled: false }), at(3, 12)))
check(
  'in words',
  describeRepeat(base({ repeat: 'week', day: 3, time: '14:30' })) === 'Every Wednesday at 14:30' &&
    describeRepeat(base({ repeat: 'hours', hours: 1 })) === 'Every hour'
)

// ---- 2. The app ----
const tmp = process.env.SCHEDULE_TMP
if (!tmp) throw new Error('Set SCHEDULE_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'schedule-check')
const userData = join(root, 'userData')
rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const live = process.env.LIVE === '1'
const hourAgo = Date.now() - 2 * 3_600_000
const overdue = (id: string, agentId: string, prompt: string): Schedule =>
  base({ id, agentId, prompt, repeat: 'hours', hours: 1, createdAt: hourAgo })
// The Engineer has a task from the Owner waiting from last time, so its queue starts paused
// (delegated work alone would carry on by itself: see resumesAlone in src/main/agent.ts). Files
// left in userData itself move to the crew's folder at start (see src/main/crews.ts).
writeFileSync(
  join(userData, 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: null,
      log: [],
      queue: [{ prompt: 'Left from last time', source: 'owner' }],
      current: null,
      paused: null,
      totals: null
    }
  })
)
writeFileSync(
  join(userData, 'runtime.json'),
  JSON.stringify({
    schedules: [
      overdue('seed-eng', 'engineer', 'Check the build'),
      ...(live ? [overdue('seed-res', 'researcher', 'Reply with just the word OK.')] : [])
    ]
  })
)

// Pasted files: one from 40 days ago, deleted at start; one from today, kept.
const pasted = join(userData, 'attachments')
mkdirSync(pasted)
writeFileSync(join(pasted, 'old.png'), 'x')
writeFileSync(join(pasted, 'new.png'), 'x')
const fortyDays = new Date(Date.now() - 40 * 86_400_000)
utimesSync(join(pasted, 'old.png'), fortyDays, fortyDays)

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off', CREW_SCHEDULE_EVERY_MS: '500' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: root
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.waitForSelector('.cam-canvas')
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const schedule = async (id: string): Promise<Schedule | undefined> =>
  (await snap()).schedules.find((s) => s.id === id)
const stored = (): Schedule[] => {
  const active = JSON.parse(readFileSync(join(userData, 'crews.json'), 'utf8')).active
  return JSON.parse(readFileSync(join(userData, 'crews', active, 'runtime.json'), 'utf8')).schedules
}

// Several checks of the timer have passed by now.
await page.waitForTimeout(2500)
check(
  'pasted files older than 30 days are deleted at start, newer ones kept',
  !existsSync(join(pasted, 'old.png')) && existsSync(join(pasted, 'new.png'))
)
const eng = (await snap()).agents.find((a) => a.agent.id === 'engineer')!
check('a paused queue keeps its schedule waiting', (await schedule('seed-eng'))?.lastRun === null)
check('and nothing was added to it', eng.agent.queued === 1 && !!eng.agent.paused, eng.agent)

// The card.
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.locator('.tabs button', { hasText: 'Profile' }).click()
const card = page.locator('.config-card[data-section="Schedule"]')
check(
  'the closed card counts them',
  (await card.locator('.config-summary').textContent()) === '1 of 1 on'
)
await card.locator('.config-card-head').click()
check('lists the seeded schedule', (await card.locator('.schedule-list li').count()) === 1)
check(
  'an overdue one on a paused queue says it is due and why it waits',
  ((await card.locator('.schedule-list li').first().textContent()) ?? '').includes(
    "due now, waiting until Engineer's queue is resumed"
  ),
  await card.locator('.schedule-list li').first().textContent()
)
await card.locator('textarea').fill('Tidy the changelog')
await card.locator('select[aria-label="How often"]').selectOption('week')
await card.locator('select[aria-label="Day"]').selectOption('3')
await card.locator('input[type=time]').fill('14:30')
await card.locator('button', { hasText: 'Add' }).click()
await card.locator('.schedule-list li').nth(1).waitFor()
const added = (await snap()).schedules.find((s) => s.prompt === 'Tidy the changelog')
check(
  'add: saved for this teammate as picked',
  added?.agentId === 'engineer' &&
    added.repeat === 'week' &&
    added.day === 3 &&
    added.time === '14:30' &&
    added.enabled,
  added
)
check(
  'add: shown in words with its next run',
  ((await card.locator('.schedule-list li').nth(1).textContent()) ?? '').includes(
    'Every Wednesday at 14:30 · next'
  )
)
check('add: the form is cleared', (await card.locator('textarea').inputValue()) === '')
const refused = await page.evaluate(() =>
  window.api.schedules
    .save({ agentId: 'engineer', prompt: '  ', repeat: 'day', time: '09:00', day: 0, hours: 1 })
    .then(() => false)
    .catch(() => true)
)
check('an empty request is refused', refused)
const noGuide = await page.evaluate(() =>
  window.api.schedules
    .save({ agentId: 'guide', prompt: 'Hi', repeat: 'day', time: '09:00', day: 0, hours: 1 })
    .then(() => false)
    .catch(() => true)
)
check('Guide takes no schedules', noGuide)

// (A click, not uncheck(): the tick follows the saved state a moment later.)
await card.locator('.schedule-list li').nth(1).locator('input[type=checkbox]').click()
await page.waitForFunction(
  async (id) => (await window.api.snapshot()).schedules.find((s) => s.id === id)?.enabled === false,
  added!.id
)
check('switch off: saved', stored().find((s) => s.id === added!.id)?.enabled === false)
await card.locator('.config-card-head').click()
check(
  'switch off: the closed card says so',
  (await card.locator('.config-summary').textContent()) === '1 of 2 on'
)
await card.locator('.config-card-head').click()
await card.locator('.schedule-list li').nth(1).locator('button', { hasText: 'Delete' }).click()
await page.waitForFunction(async () => (await window.api.snapshot()).schedules.length < 3)
check('delete: gone', !(await schedule(added!.id)) && !stored().some((s) => s.id === added!.id))

await page.evaluate(() =>
  window.api.schedules.save({
    agentId: 'designer',
    prompt: 'Review the icons',
    repeat: 'day',
    time: '08:00',
    day: 0,
    hours: 1
  })
)
check(
  'another teammate has its own',
  (await snap()).schedules.some((s) => s.agentId === 'designer')
)
await page.evaluate(() => window.api.removeAgent('designer'))
check(
  "a removed teammate's schedules go with it",
  !(await snap()).schedules.some((s) => s.agentId === 'designer')
)

// ---- LIVE: a schedule that came due while the app was closed is sent once ----
if (live) {
  const researcher = async (): Promise<CrewSnapshot['agents'][number]> =>
    (await snap()).agents.find((a) => a.agent.id === 'researcher')!
  for (let i = 0; i < 360; i++) {
    const r = await researcher()
    if (r.log.some((e) => e.kind === 'result') && !r.agent.running) break
    for (const p of r.permissions)
      await page.evaluate(([id]) => window.api.respond('researcher', id, 'deny'), [p.id])
    await page.waitForTimeout(500)
  }
  const log = (await researcher()).log
  const tasks = log.flatMap((e) => (e.kind === 'task' ? [e] : []))
  check('live: sent once', tasks.length === 1, tasks)
  check('live: marked as coming from the schedule', tasks[0]?.from === 'Schedule', tasks[0])
  check(
    'live: the task finished',
    log.some((e) => e.kind === 'result' && e.result.ok),
    log.map((e) => e.kind)
  )
  const ran = (await schedule('seed-res'))?.lastRun ?? 0
  check('live: its last run is recorded', ran > hourAgo)
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
