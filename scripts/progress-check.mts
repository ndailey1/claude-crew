// Levels and trophies, without any Claude calls. First the rules (src/shared/progress.ts): XP
// from finished tasks, the level steps, and what earns each trophy. Then the app, with a crew
// that has some history and finished tasks faked in the dashboard: levels show in Trophies and
// levels, what was already earned raises no toast, a new level and a new trophy each do, the
// shelf lists them, and trophies are kept with the crew.
// Usage: PROGRESS_TMP=<scratch dir> npx tsx scripts/progress-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  earnedTrophies,
  levelOf,
  levelProgress,
  TROPHIES,
  xpForLevel,
  xpOf,
  type Facts
} from '../src/shared/progress'
import type { AgentUsage, CrewSnapshot } from '../src/shared/types'

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

// ---- 1. The rules ----
check('XP: 20 a task plus the turns in them', xpOf({ tasks: 3, turns: 10 }) === 70)
check(
  'levels start at 1 and each takes 50 XP more than the last',
  [1, 2, 3, 4, 5].map(xpForLevel).join() === '0,50,150,300,500'
)
check(
  'a level is reached exactly at its XP',
  [0, 49, 50, 149, 150, 499, 500].map(levelOf).join() === '1,1,2,2,3,4,5'
)
check('progress through a level', levelProgress(100) === 0.5 && levelProgress(50) === 0)
const none: Facts = {
  tasks: 0,
  managerTasks: [0, 0],
  topLevel: 1,
  delegated: false,
  planApproved: false,
  checklistDone: false,
  scheduleRan: false,
  todosDone: 0,
  crews: 1
}
check('a new crew has no trophies', earnedTrophies(none).length === 0)
check(
  'a first task earns the first trophy only',
  earnedTrophies({ ...none, tasks: 1, managerTasks: [1, 0] }).join() === 'first-task'
)
check(
  'every manager having done a task',
  earnedTrophies({ ...none, tasks: 2, managerTasks: [1, 1] }).includes('whole-team') &&
    !earnedTrophies({ ...none, tasks: 5, managerTasks: [5] }).includes('whole-team')
)
check(
  'everything at once earns them all',
  earnedTrophies({
    tasks: 50,
    managerTasks: [25, 25],
    topLevel: 5,
    delegated: true,
    planApproved: true,
    checklistDone: true,
    scheduleRan: true,
    todosDone: 5,
    crews: 3
  }).length === TROPHIES.length
)

// ---- 2. The app ----
const tmp = process.env.PROGRESS_TMP
if (!tmp) throw new Error('Set PROGRESS_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'progress-check')
const userData = join(root, 'userData')
rmSync(root, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const usage = (tasks: number, turns: number): AgentUsage => {
  const total = {
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    turns,
    tasks
  }
  return { day: new Date().toISOString().slice(0, 10), today: total, total, lastTask: null }
}
// The Engineer already finished three tasks (70 XP: level 2) before this start. Files left in
// userData itself move to the crew's folder at start.
writeFileSync(
  join(userData, 'sessions.json'),
  JSON.stringify({
    engineer: {
      sessionId: null,
      log: [],
      queue: [],
      current: null,
      paused: null,
      totals: null,
      usage: usage(3, 10)
    }
  })
)

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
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
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const toasts = page.locator('.toast')
const star = page.locator('.trophy-button')
// Levels show in Trophies and levels only (the star count opens it), not on the crew rows.
const level = async (id: string): Promise<string> => {
  await star.click()
  const who = page.locator(`.level-list li[data-agent="${id}"] .level-who`)
  const text = (await who.count()) ? ((await who.textContent()) ?? '') : ''
  await page.keyboard.press('Escape')
  return text
}

await page.waitForTimeout(800)
check(
  "a teammate's level shows in Trophies and levels",
  (await level('engineer')).endsWith('level 2'),
  await level('engineer')
)
check('someone with no tasks is level 1', (await level('researcher')).endsWith('level 1'))
check('Guide has no level', (await level('guide')) === '')
check('crew rows carry no level badge', !/Lv \d/.test(await page.locator('.crew-list').innerText()))
check('what was already earned raises no toast', (await toasts.count()) === 0)
check('and is already on the shelf', (await star.textContent()) === `★ 1/${TROPHIES.length}`)

// A new level.
await send({ agentId: 'engineer', type: 'usage', usage: usage(7, 20) })
await toasts.first().waitFor()
check(
  'a new level raises a toast',
  ((await toasts.first().textContent()) ?? '').toLowerCase().includes('engineer reached level 3'),
  await toasts.allTextContents()
)
check('and shows in Trophies and levels', (await level('engineer')).endsWith('level 3'))
await toasts.first().click()
check('a click sends the toast away', (await toasts.count()) === 0)

// A new trophy: every manager has now finished a task.
const snap: CrewSnapshot = await page.evaluate(() => window.api.snapshot())
for (const a of snap.agents)
  if (!['ceo', 'guide', 'engineer'].includes(a.agent.id))
    await send({ agentId: a.agent.id, type: 'usage', usage: usage(1, 2) })
await page.locator('.toast-trophy').first().waitFor()
check(
  'a new trophy raises a toast',
  (await page.locator('.toast-trophy').allTextContents()).some((t) =>
    t.toLowerCase().includes('all hands')
  ),
  await toasts.allTextContents()
)
check(
  'toasts stay clear of the crew list and its buttons',
  await page.evaluate(() => {
    const toast = document.querySelector('.toast')!.getBoundingClientRect()
    const list = document.querySelector('.trophy-button')!.getBoundingClientRect()
    return toast.bottom < list.top || toast.left > list.right
  })
)
check(
  'the count goes up (ten tasks is another)',
  (await star.textContent()) === `★ 3/${TROPHIES.length}`,
  await star.textContent()
)

// The shelf.
await star.click()
const shelf = page.locator('.modal.history')
await shelf.waitFor()
check(
  'the shelf lists every trophy, the earned ones marked',
  (await shelf.locator('.trophy').count()) === TROPHIES.length &&
    JSON.stringify(
      await shelf
        .locator('.trophy.earned')
        .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.trophy))
    ) === JSON.stringify(['first-task', 'ten-tasks', 'whole-team'])
)
check(
  'and everyone with a level, but not Guide',
  (await shelf.locator('.level-list li').count()) === snap.agents.length - 1 &&
    ((await shelf.locator('.level-list li', { hasText: 'Engineer' }).textContent()) ?? '').includes(
      'level 3'
    )
)
await page.keyboard.press('Escape')

await toasts.first().waitFor({ state: 'detached', timeout: 12_000 })
check('toasts go by themselves after a few seconds', (await toasts.count()) === 0)

// Kept with the crew: after a reload they are still earned, with no toasts again.
const kept = (await page.evaluate(() => window.api.snapshot())).trophies
check('trophies are kept with the crew', kept.length === 3, kept)
await page.reload()
await page.waitForSelector('.cam-canvas')
await page.waitForTimeout(800)
check(
  'a restart keeps them, and says nothing',
  (await star.textContent()) === `★ 3/${TROPHIES.length}` && (await toasts.count()) === 0,
  await star.textContent()
)
// Ones from before, kept only in the window's storage, are carried over to the crew.
await page.evaluate(
  (crew) => localStorage.setItem(`crew.trophies.${crew}`, JSON.stringify(['legacy-trophy'])),
  snap.crews.active
)
await page.reload()
await page.waitForSelector('.cam-canvas')
await page.waitForTimeout(800)
check(
  'trophies from the window storage move to the crew',
  (await page.evaluate(() => window.api.snapshot())).trophies.includes('legacy-trophy')
)
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
