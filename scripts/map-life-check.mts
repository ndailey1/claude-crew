// Work shown on the map, without any Claude calls (states are faked in the dashboard and read
// back through the map's debug hook): a teammate with a checklist to follow gets a progress
// bar over its head, a finished task shows a check mark and a failed one smoke, both clear away
// by themselves, and neither shows for someone who asked their computer for less motion. Someone
// who has finished stays at their desk until all the work they could be waiting on is finished.
// Usage: MAPLIFE_TMP=<scratch dir> npx tsx scripts/map-life-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentInfo, ChecklistItem, CrewSnapshot } from '../src/shared/types'

const tmp = process.env.MAPLIFE_TMP
if (!tmp) throw new Error('Set MAPLIFE_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'map-life-check')
const userData = join(root, 'userData')
const shots = process.env.SHOTS ?? join(root, 'shots')
rmSync(root, { recursive: true, force: true })
for (const dir of [userData, shots]) mkdirSync(dir, { recursive: true })

let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`
  )
}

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
// The map's own state, for the checks to read.
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(800)
type Engine = {
  bars: Map<string, [number, number]>
  particles: { gravity: number; vy: number }[]
  stateOf(id: string): { action: string; emote: string | null; room: string | null } | null
}
const world = <T,>(read: (engine: Engine) => T): Promise<T> =>
  page.evaluate(
    (fn) =>
      new Function('e', `return (${fn})(e)`)(
        (window as unknown as { __crewWorld: Engine }).__crewWorld
      ),
    read.toString()
  )
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
const snapshot = (await page.evaluate(() => window.api.snapshot())) as CrewSnapshot
const info: AgentInfo = snapshot.agents.find((a) => a.agent.id === 'engineer')!.agent
const status = (patch: Partial<AgentInfo>): Promise<void> =>
  send({ agentId: 'engineer', type: 'agent', agent: { ...info, ...patch } })
const steps = (...s: ChecklistItem['status'][]): Promise<void> =>
  send({
    agentId: 'engineer',
    type: 'checklist',
    items: s.map((status, i) => ({ text: `Step ${i + 1}`, status }))
  })
const particles = (): Promise<number> => world((e) => e.particles.length)

// ---- The progress bar ----
check('nobody has a bar to begin with', (await world((e) => e.bars.size)) === 0)
await status({ running: true, status: 'thinking' })
await steps('completed', 'in_progress', 'pending')
await page.waitForFunction(() =>
  (window as unknown as { __crewWorld: Engine }).__crewWorld.bars.has('engineer')
)
check(
  'a teammate with a checklist gets a bar with how far along it is',
  JSON.stringify(await world((e) => e.bars.get('engineer'))) === '[1,3]'
)
await page.locator('.seg button', { hasText: 'Follow' }).click()
await page.waitForTimeout(1500)
await page.screenshot({ path: join(shots, 'bar.png') })
await steps('completed', 'completed', 'completed')
await page.waitForTimeout(300)
check(
  'every step done but still working: the bar is full',
  JSON.stringify(await world((e) => e.bars.get('engineer'))) === '[3,3]'
)

// ---- A check mark on a finished task ----
const emote = (): Promise<string | null> => world((e) => e.stateOf('engineer')?.emote ?? null)
check('no check mark yet', (await emote()) !== '✓')
await status({ running: false, status: 'done' })
await page.waitForFunction(
  () =>
    (window as unknown as { __crewWorld: Engine }).__crewWorld.stateOf('engineer')?.emote === '✓',
  undefined,
  { timeout: 5000 }
)
check(
  'a finished task shows a check mark over them, and nothing flies about',
  (await particles()) === 0
)
await page.screenshot({ path: join(shots, 'check.png') })
check('and the finished checklist takes the bar away', (await world((e) => e.bars.size)) === 0)
await page.waitForFunction(
  () =>
    (window as unknown as { __crewWorld: Engine }).__crewWorld.stateOf('engineer')?.emote !== '✓',
  undefined,
  { timeout: 6000 }
)
check('the check mark goes by itself', true)

// ---- Smoke on a failed one ----
await status({ running: true, status: 'thinking' })
await page.waitForTimeout(200)
await status({ running: false, status: 'failed' })
await page.waitForFunction(
  () => (window as unknown as { __crewWorld: Engine }).__crewWorld.particles.length > 0
)
check(
  'a failed task puffs smoke, which rises',
  await world((e) => e.particles.every((p) => p.gravity === 0 && p.vy < 0))
)
await page.waitForFunction(
  () => (window as unknown as { __crewWorld: Engine }).__crewWorld.particles.length === 0,
  undefined,
  { timeout: 5000 }
)

// ---- At the desk until all the work is finished ----
const ceo = snapshot.agents.find((a) => a.agent.id === 'ceo')!.agent
const ceoStatus = (patch: Partial<AgentInfo>): Promise<void> =>
  send({ agentId: 'ceo', type: 'agent', agent: { ...ceo, ...patch } })
const office = snapshot.layout.rooms.find((r) => r.owner === 'engineer')?.id ?? info.team
const room = (): Promise<string | null> => world((e) => e.stateOf('engineer')?.room ?? null)
const inRoom = (id: string, timeout: number): Promise<boolean> =>
  page
    .waitForFunction(
      (want) =>
        (window as unknown as { __crewWorld: Engine }).__crewWorld.stateOf('engineer')?.room ===
        want,
      id,
      { timeout }
    )
    .then(
      () => true,
      () => false
    )
await ceoStatus({ running: true, status: 'thinking' })
await status({ running: true, status: 'thinking' })
await page.waitForTimeout(200)
await status({ running: false, status: 'done' })
// Someone free to go heads for the hangout 2.5 seconds after finishing.
await page.waitForTimeout(6000)
check(
  'finished while the CEO is still working: stays in their own office',
  (await room()) === office,
  await room()
)
await page.screenshot({ path: join(shots, 'at-desk.png') })
await ceoStatus({ running: false, status: 'done' })
check(
  'once the CEO has finished too, they are free to go to the hangout',
  await inRoom('hangout', 25_000),
  await room()
)
await status({ running: false, status: 'done', queued: 1 })
check(
  'a task waiting in their queue brings them back to their desk',
  await inRoom(office, 5000),
  await room()
)
await status({ running: false, status: 'idle', queued: 0 })
check('Idle is free to go', await inRoom('hangout', 25_000), await room())

// ---- Less motion ----
await page.emulateMedia({ reducedMotion: 'reduce' })
await status({ running: true, status: 'thinking' })
await page.waitForTimeout(200)
await status({ running: false, status: 'done' })
await page.waitForTimeout(500)
check('nothing is thrown for someone who asked for less motion', (await particles()) === 0)
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
console.log(`Screenshots: ${shots}`)
process.exit(failed ? 1 : 0)
