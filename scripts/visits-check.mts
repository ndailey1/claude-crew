// Visits on the map: when the CEO hands a manager a job it walks over to them, a manager who
// reports back walks to the CEO, and a message walks the sender to the receiver. Each visit
// talks for a moment ('…') and then goes back. An approval during a visit still shows its
// YES/NO on the map and the asker heads for the Owner. The map part drives the engine
// directly (no Claude calls); with LIVE=1 one real hand-off on Haiku checks that the app sends
// the visit for a delegation and for the report back. Throwaway userData, window off-screen.
//   npx electron-vite build && USER_DATA=<scratch> [LIVE=1] npx tsx scripts/visits-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CrewSnapshot } from '../src/shared/types'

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
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1500)
// Every visit the app sends, for the live part.
await page.evaluate(() => {
  const w = window as unknown as { __visits: unknown[] }
  w.__visits = []
  window.api.onEvent((e) => {
    if (e.type === 'visit') w.__visits.push(e)
  })
})

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const shot = (name: string): Promise<Buffer> =>
  page.screenshot({ path: resolve(userData, '..', `visits-${name}.png`) })

type Seen = { x: number; y: number; kind: string; emote: string | null; arrived: boolean }
const seen = (id: string): Promise<Seen | null> =>
  page.evaluate((id) => {
    const w = (window as unknown as { __crewWorld: { chars: Map<string, Record<string, never>> } })
      .__crewWorld
    const c = w.chars.get(id) as unknown as {
      x: number
      y: number
      action: { kind: string }
      emote: string | null
      arrived: boolean
    }
    return c ? { x: c.x, y: c.y, kind: c.action.kind, emote: c.emote, arrived: c.arrived } : null
  }, id)
const visit = (from: string, to: string, why: string): Promise<void> =>
  page.evaluate(
    ({ from, to, why }) =>
      (
        window as unknown as { __crewWorld: { visit: (f: string, t: string, w: string) => void } }
      ).__crewWorld.visit(from, to, why),
    { from, to, why }
  )
const next = (a: Seen, b: Seen): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1
const text = (sel: string): Promise<string> =>
  page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? '', sel)
// Waits until the visitor stands next to the target with its speech bubble up.
const talking = async (from: string, to: string, ms = 15_000): Promise<boolean> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const [a, b] = [await seen(from), await seen(to)]
    if (a && b && a.kind === 'visit' && a.arrived && a.emote === '…' && next(a, b)) return true
    await page.waitForTimeout(150)
  }
  return false
}
const until = async (what: () => Promise<boolean>, ms = 15_000): Promise<boolean> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await what()) return true
    await page.waitForTimeout(150)
  }
  return false
}

const snap = (await page.evaluate(() => window.api.snapshot())) as CrewSnapshot
const managers = snap.agents.filter((a) => a.agent.id !== 'ceo' && a.agent.kind === 'manager')
const [eng, ops] = [managers[0].agent, managers[1].agent]
const ceoHome = await seen('ceo')

// ---- A job handed over: the CEO walks to the manager, talks, and goes back ----
console.log('# The CEO hands over a job')
await visit('ceo', eng.id, 'delegate')
const said = `goes to give ${eng.name.toUpperCase()} a job`
const lineShown = await until(
  async () => (await text('.cam-panel .gb-textbox')).includes(said),
  8000
)
check('the text box says where the CEO is going', lineShown, await text('.cam-panel .gb-textbox'))
check('the CEO walks over and talks next to the manager', await talking('ceo', eng.id))
await shot('delegate')
const back = await until(async () => {
  const c = await seen('ceo')
  return !!c && c.kind !== 'visit' && c.x === ceoHome!.x && c.y === ceoHome!.y
}, 20_000)
check('then the CEO goes back to its desk', back)

// ---- A report back: the manager walks to the CEO ----
console.log('\n# A manager reports back')
await visit(eng.id, 'ceo', 'report')
check('the manager walks to the CEO and talks', await talking(eng.id, 'ceo'))
await shot('report')
check(
  'and leaves the visit after a moment',
  await until(async () => (await seen(eng.id))?.kind !== 'visit', 10_000)
)

// ---- Two visits in a row are made one after the other ----
console.log('\n# Two hand-offs in a row')
await visit('ceo', eng.id, 'delegate')
await visit('ceo', ops.id, 'delegate')
check('the CEO visits the first manager', await talking('ceo', eng.id))
check('then the second', await talking('ceo', ops.id, 20_000))

// ---- A message: sender to receiver; staff never visit; stale visits are dropped ----
console.log('\n# A message, and visits that should not happen')
await visit(ops.id, eng.id, 'message')
check('the sender walks to the receiver', await talking(ops.id, eng.id))
const before = await seen(eng.id)
await visit(eng.id, eng.id, 'message')
await page.waitForTimeout(500)
check('nobody visits themselves', (await seen(eng.id))?.kind !== 'visit', JSON.stringify(before))
await visit('nobody', eng.id, 'message')
await visit(eng.id, 'nobody', 'message')
await page.waitForTimeout(300)
check('unknown agents are ignored', (await seen(eng.id))?.kind !== 'visit')

// ---- The app's own visit signal reaches the map ----
console.log('\n# A visit sent by the app')
await until(async () => (await seen('ceo'))?.kind !== 'visit', 20_000)
await app.evaluate(
  ({ BrowserWindow }, to) =>
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
      type: 'visit',
      from: 'ceo',
      to,
      why: 'delegate'
    }),
  ops.id
)
check('the CEO walks over when the app says so', await talking('ceo', ops.id))

// ---- An approval during a visit wins: YES/NO on the map, the asker asks with a "!" ----
console.log('\n# An approval during a visit')
await until(async () => (await seen('ceo'))?.kind !== 'visit', 20_000)
await visit(ops.id, 'ceo', 'report')
await until(async () => (await seen(ops.id))?.kind === 'visit', 5000)
const fake = {
  id: 'fake-write',
  toolName: 'Write',
  input: { file_path: join(ops.workdir, 'notes.md'), content: 'hi\n' },
  canAlwaysAllow: true,
  agentId: ops.id,
  agentName: ops.name
}
await app.evaluate(
  ({ BrowserWindow, ipcMain }, { agent, request }) => {
    for (const channel of ['crew:respond', 'crew:answer']) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, () => undefined)
    }
    const wc = BrowserWindow.getAllWindows()[0].webContents
    wc.send('crew:event', {
      type: 'agent',
      agentId: agent.id,
      agent: { ...agent, status: 'waiting_approval', tool: { name: 'Write', summary: 'notes.md' } }
    })
    wc.send('crew:event', { type: 'permission', agentId: agent.id, request, requests: [request] })
  },
  { agent: ops, request: fake }
)
check(
  'the asker drops the visit for the approval',
  await until(async () => (await seen(ops.id))?.kind === 'ask', 5000)
)
check(
  'the request shows YES/NO on the map',
  await until(async () => (await text('.cam-screen .gb-menu')) === 'YESNO', 5000)
)
await shot('approval')
// It only walks over to the Owner once the approval has waited a while (here: made to look
// 50s old), and then not again for ten minutes.
const age = (id: string, ms: number): Promise<void> =>
  page.evaluate(
    ([id, ms]) => {
      const w = (
        window as unknown as { __crewWorld: { chars: Map<string, { statusSince: number }> } }
      ).__crewWorld
      w.chars.get(id as string)!.statusSince = performance.now() - (ms as number)
    },
    [id, ms] as const
  )
check('right away it asks with a "!" where it is', (await seen(ops.id))?.emote === '!')
await age(ops.id, 50_000)
check(
  'an approval left waiting brings it over to the Owner',
  await until(async () => (await seen(ops.id))?.kind === 'approval', 5000)
)
const as = (status: string, tool?: { name: string; summary: string }): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }, [agent, status, tool]) =>
      BrowserWindow.getAllWindows()[0].webContents.send('crew:event', {
        type: 'agent',
        agentId: agent.id,
        agent: { ...agent, status, tool: tool ?? null }
      }),
    [ops, status, tool] as const
  )
const write = { name: 'Write', summary: 'notes.md' }
// Another one straight after: it is still by the Owner, so it stays there.
await as('thinking')
await as('waiting_approval', write)
await page.waitForTimeout(1000)
check(
  'a second approval straight after: it stays by the Owner',
  (await seen(ops.id))?.kind === 'approval'
)
// Back at work, then another within ten minutes: it asks from where it is, even when it waits.
await as('running_tool', { name: 'Bash', summary: 'npm test' })
await until(async () => (await seen(ops.id))?.kind === 'tool', 5000)
await as('waiting_approval', write)
await until(async () => (await seen(ops.id))?.kind === 'ask', 5000)
await age(ops.id, 50_000)
await page.waitForTimeout(1500)
check('one soon after, back at work: it stays put and asks', (await seen(ops.id))?.kind === 'ask')
await app.evaluate(({ BrowserWindow }, agent) => {
  const wc = BrowserWindow.getAllWindows()[0].webContents
  wc.send('crew:event', { type: 'agent', agentId: agent.id, agent })
  wc.send('crew:event', { type: 'permission', agentId: agent.id, request: null, requests: [] })
}, ops)

// ---- Live: the app itself sends the visits for a real hand-off and its report ----
if (process.env.LIVE) {
  console.log('\n# Live: a real hand-off on Haiku')
  await page.evaluate(
    async (name) => {
      for (const id of ['ceo', name.id]) await window.api.updateAgent(id, { model: 'haiku' })
      await window.api.run(
        'ceo',
        `Delegate this to ${name.name}: reply with the single word "pong" and do nothing else.`
      )
    },
    { id: eng.id, name: eng.name }
  )
  type V = { from: string; to: string; why: string }
  const visits = (): Promise<V[]> =>
    page.evaluate(() => (window as unknown as { __visits: V[] }).__visits)
  const sent = await until(
    async () => (await visits()).some((v) => v.why === 'delegate' && v.to === eng.id),
    120_000
  )
  check('a delegation sends the CEO to the manager', sent, JSON.stringify(await visits()))
  check('and the map walks the CEO over', sent && (await talking('ceo', eng.id, 20_000)))
  const reported = await until(
    async () => (await visits()).some((v) => v.why === 'report' && v.from === eng.id),
    180_000
  )
  check('the report back sends the manager to the CEO', reported, JSON.stringify(await visits()))
  if (reported) await shot('live-report')
}

await shot('end')
await app.close()
console.log(failures ? `${failures} failure(s)` : 'All checks passed')
process.exit(failures ? 1 : 0)
