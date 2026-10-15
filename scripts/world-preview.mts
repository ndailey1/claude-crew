import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const app = await electron.launch({
  args: [resolve('out/main/index.js'), '--force-device-scale-factor=2']
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-screen')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)

type Fake = {
  id: string
  name: string
  team: string
  status: string
  parentId?: string | null
  tool?: { name: string; summary: string } | null
}
const base = {
  role: 'x',
  workdir: '/tmp',
  model: null,
  sessionId: null,
  running: true,
  activity: ''
}

async function world(fn: string, arg: unknown): Promise<void> {
  await page.evaluate(
    ([fn, arg]) => {
      const w = (window as unknown as Record<string, Record<string, (a: unknown) => void>>)
        .__crewWorld
      w[fn as string](arg)
    },
    [fn, arg] as const
  )
}
async function sync(agents: Fake[]): Promise<void> {
  await world(
    'sync',
    agents.map((a, i) => ({ ...base, tool: null, parentId: null, accent: i, ...a }))
  )
}
async function shot(file: string, wait: number): Promise<void> {
  await page.waitForTimeout(wait)
  await page.locator('.cam-screen').screenshot({ path: `${shots}/${file}.png` })
}

const crew: Fake[] = [
  {
    id: 'eng',
    name: 'Engineer',
    team: 'engineering',
    status: 'running_tool',
    tool: { name: 'Edit', summary: '/repo/app.ts' }
  },
  {
    id: 'ops',
    name: 'Ops',
    team: 'ops',
    status: 'running_tool',
    tool: { name: 'Bash', summary: 'deploy' }
  },
  {
    id: 'res',
    name: 'Research',
    team: 'research',
    status: 'running_tool',
    tool: { name: 'Read', summary: '/docs/spec.md' }
  },
  { id: 'pm', name: 'Product', team: 'product', status: 'thinking' },
  {
    id: 'des',
    name: 'Designer',
    team: 'design',
    status: 'running_tool',
    tool: { name: 'WebFetch', summary: 'dribbble' }
  },
  { id: 'qa', name: 'QA', team: 'engineering', status: 'idle' },
  { id: 'sre', name: 'SRE', team: 'ops', status: 'idle' }
]

for (let i = 0; i < 3; i++) {
  const palette = page.locator('.cam-panel .panel-foot > button')
  if ((await palette.innerText()).toUpperCase().includes('COLOR')) break
  await palette.click()
}
await world('setView', { mode: 'map' })
await sync(crew)
await shot('m1-map', 6000)

await sync([
  ...crew,
  { id: 'sub', name: 'Explorer', team: 'research', status: 'thinking', parentId: 'eng' }
])
await shot('m2-subagent-arrives', 900)

crew[0] = { ...crew[0], status: 'waiting_approval', tool: { name: 'Bash', summary: 'git push' } }
await sync([
  ...crew,
  {
    id: 'sub',
    name: 'Explorer',
    team: 'research',
    status: 'running_tool',
    parentId: 'eng',
    tool: { name: 'Grep', summary: 'TODO' }
  }
])
await shot('m3-approval-map', 5000)

await world('setView', { mode: 'room', room: 'lobby' })
await shot('m4-lobby', 1200)
await world('setView', { mode: 'room', room: 'hangout' })
await shot('m5-hangout', 1200)
await world('setView', { mode: 'room', room: 'research' })
await shot('m6-research', 1200)

await sync(crew)
await world('setView', { mode: 'map' })
await shot('m7-subagent-leaves', 2500)
await page.screenshot({ path: `${shots}/m8-full.png` })
await app.close()
