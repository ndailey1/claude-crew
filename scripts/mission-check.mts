// The Mission log (Board tab) lists the managers' work and to-do items, not chat: the CEO's
// replies to the Owner's messages and to managers' reports, and Guide's answers, stay out of Up
// next, Working, Done today and Failed today, and each column's count is the number of cards
// under it. Whatever waits for the Owner still shows under Needs you. The log is faked through
// the main process like sounds-check, so no Claude calls. Throwaway userData, window off-screen.
// LIVE=1 adds one small Haiku task: the CEO asks a question, the Owner clicks Skip, and the
// "has a question" chip at the top goes away and stays away.
//   npx electron-vite build && USER_DATA=<scratch> [SHOT=<file.png>] [LIVE=1] npx tsx scripts/mission-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CrewSnapshot, LogEntry } from '../src/shared/types'

const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
rmSync(userData, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  win.webContents.setBackgroundThrottling(false)
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const send = (event: unknown): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0].webContents.send('crew:event', e),
    event
  )
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())

if (process.env.LIVE === '1') {
  console.log('# Live: a skipped question clears the chip')
  await page.evaluate(() => window.api.updateAgent('ceo', { model: 'haiku' }))
  await page.evaluate(() =>
    window.api.run(
      'ceo',
      'Ask me one question with AskUserQuestion: tea or coffee? Do nothing else first. ' +
        'After my answer, reply with one short sentence and stop. Do not delegate anything.'
    )
  )
  const chip = page.locator('.inbox-chip')
  await chip.waitFor({ timeout: 120_000 })
  check(
    'the chip shows 1 and "has a question"',
    /1\s*CEO has a question/.test(await chip.innerText()),
    await chip.innerText()
  )
  await page.locator('.crew-list .crew-row:not(.sub):has(.crew-name:text-is("CEO"))').click()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  await page.waitForTimeout(500)
  check('the chip is gone right after Skip', (await chip.count()) === 0)
  check(
    'no request is left waiting',
    (await snap()).agents.every((a) => a.permissions.length === 0 && !a.permission)
  )
  // Until the CEO's turn ends: it must not come back (unless the CEO asks something new).
  let asks = 1
  let back = false
  const end = Date.now() + 120_000
  while (Date.now() < end) {
    const ceo = (await snap()).agents.find((a) => a.agent.id === 'ceo')!
    asks = ceo.log.filter((e) => e.kind === 'tool_use' && e.name === 'AskUserQuestion').length
    if ((await chip.count()) > 0) back = true
    if (!ceo.agent.running || back) break
    await page.waitForTimeout(300)
  }
  check('the chip stays gone until the CEO has finished', !back, `questions asked: ${asks}`)
  const ceo = (await snap()).agents.find((a) => a.agent.id === 'ceo')!
  check(
    'the chat records the skip',
    ceo.log.some((e) => e.kind === 'permission' && e.by === 'skipped')
  )
  check(
    'the CEO is not left waiting for approval',
    ceo.agent.status !== 'waiting_approval',
    ceo.agent.status
  )
}

console.log('# The Mission log shows work, not chat')
const all = await snap()
const ceo = all.agents.find((a) => a.agent.id === 'ceo')!.agent
const guide = all.agents.find((a) => a.agent.id === 'guide')!.agent
const managers = all.agents.filter(
  (a) => a.agent.id !== 'ceo' && a.agent.id !== 'guide' && a.agent.kind === 'manager'
)
const [eng, ops] = [managers[0].agent, managers[1].agent]
let ts = Date.now() - 30 * 60000
const log = async (agentId: string, entry: Record<string, unknown>): Promise<void> => {
  ts += 1000
  await send({ type: 'log', agentId, entry: { ...entry, ts } as LogEntry })
}
const done = async (agentId: string, text: string, from?: string, ok = true): Promise<void> => {
  await log(agentId, { kind: 'task', text, ...(from && { from }) })
  await log(agentId, { kind: 'result', result: { ok, durationMs: 1000, turns: 1, text: 'ok' } })
}
// Chat with the CEO, a manager's report to it, Guide's answer: none of these is board work.
await done('ceo', 'Where is it?')
await done('ceo', 'Where is the usage bar?')
await done('ceo', 'This chat reply failed', undefined, false)
await done('ceo', `${eng.name} reported back: finished the header`, eng.name)
await done(guide.id, 'How do I add a teammate?')
// Work: to-do items and schedules the CEO started, and what managers were given.
await done('ceo', 'To-do item 6: Remove dead budget-pause code', 'To-do')
await done('ceo', 'To-do item 7: This one failed', 'To-do', false)
await done('ceo', 'Daily check on the crew', 'Schedule')
await done(eng.id, 'Fix the header spacing', 'CEO')
await done(eng.id, 'Rename the tabs', 'CEO', false)
await done(ops.id, 'Asked by the Owner directly: tidy the release notes')
// Under way: a manager on a task, and the CEO answering a chat message.
await log(ops.id, { kind: 'task', text: 'Package the release', from: 'CEO', delegated: true })
await send({ type: 'agent', agentId: ops.id, agent: { ...ops, running: true, status: 'thinking' } })
await log('ceo', { kind: 'task', text: 'A chat message the CEO is answering now' })
await send({ type: 'agent', agentId: 'ceo', agent: { ...ceo, running: true, status: 'thinking' } })
// Queued: a chat message for the CEO, a to-do start for the CEO, a task for a manager.
await send({
  type: 'queue',
  agentId: 'ceo',
  items: [
    { id: 'q1', text: 'A queued chat message', own: true },
    { id: 'q2', text: 'To-do item 8: Queued item', from: 'To-do', own: false }
  ]
})
await send({
  type: 'queue',
  agentId: eng.id,
  items: [{ id: 'q3', text: 'Queued for a manager', from: 'CEO', own: false }]
})

await page.locator('.tabs button', { hasText: 'Board' }).click()
await page.getByRole('button', { name: 'Mission log', exact: true }).click()
await page.waitForSelector('.mission-board')
const column = async (id: string): Promise<{ count: number; cards: string[] }> => {
  const col = page.locator(`.mission-${id}`)
  return {
    count: Number(await col.locator('h3 .hint').innerText()),
    cards: await col.locator('.mission-card .mission-text').allInnerTexts()
  }
}
const expected: Record<string, string[]> = {
  next: ['To-do item 8: Queued item', 'Queued for a manager'],
  working: ['Package the release'],
  you: [],
  done: [
    'Asked by the Owner directly: tidy the release notes',
    'Fix the header spacing',
    'Daily check on the crew',
    'To-do item 6: Remove dead budget-pause code'
  ],
  failed: ['Rename the tabs', 'To-do item 7: This one failed']
}
for (const [id, want] of Object.entries(expected)) {
  const got = await column(id)
  check(
    `${id}: only work is listed`,
    JSON.stringify(got.cards) === JSON.stringify(want),
    JSON.stringify(got.cards)
  )
  check(`${id}: the count matches the cards (${want.length})`, got.count === got.cards.length)
}
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
await page.keyboard.press('Escape')

// A question from the CEO while it answers a chat message still shows under Needs you.
await send({
  type: 'agent',
  agentId: 'ceo',
  agent: { ...ceo, running: true, status: 'waiting_approval' }
})
await page.getByRole('button', { name: 'Mission log', exact: true }).click()
const you = await column('you')
check(
  'what waits for the Owner shows under Needs you, chat or not',
  you.count === 1 && you.cards[0] === 'A chat message the CEO is answering now',
  JSON.stringify(you.cards)
)

await app.close()
console.log(failures ? `\n${failures} FAILED` : '\nAll passed')
process.exit(failures ? 1 : 0)
