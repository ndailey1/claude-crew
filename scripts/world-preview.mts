import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const app = await electron.launch({ args: [resolve('out/main/index.js')] })
const page = await app.firstWindow()
await page.waitForSelector('.gb-shell')
await page.evaluate(() => {
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)

const base = {
  role: 'x',
  workdir: '/tmp',
  model: null,
  sessionId: null,
  running: true,
  activity: ''
}
type Fake = { id: string; name: string; status: string; tool?: { name: string; summary: string } }
async function show(agents: Fake[], wait: number, file: string): Promise<void> {
  await page.evaluate(
    ([agents, base]) =>
      (window as unknown as { __crewWorld: { sync(a: unknown[]): void } }).__crewWorld.sync(
        (agents as Fake[]).map((a) => ({ ...(base as object), tool: null, ...a }))
      ),
    [agents, base] as const
  )
  await page.waitForTimeout(wait)
  await page.locator('.gb-shell').screenshot({ path: `${shots}/${file}.png` })
}

const crew = (statuses: Partial<Fake>[]): Fake[] =>
  statuses.map((s, i) => ({
    id: `a${i}`,
    name: ['Engineer', 'Ops', 'Research', 'QA'][i],
    status: 'idle',
    ...s
  }))

await show(
  crew([{ status: 'running_tool', tool: { name: 'Read', summary: '/repo/src/index.ts' } }]),
  2500,
  'w1-read'
)
await show(
  crew([{ status: 'running_tool', tool: { name: 'Bash', summary: 'npm test' } }]),
  2500,
  'w2-bash'
)
await show(
  crew([{ status: 'waiting_approval', tool: { name: 'Write', summary: '/repo/notes.md' } }]),
  2500,
  'w3-approval'
)
await show(
  crew([
    { status: 'running_tool', tool: { name: 'Edit', summary: '/repo/a.ts' } },
    { status: 'running_tool', tool: { name: 'Bash', summary: 'deploy' } },
    { status: 'running_tool', tool: { name: 'WebSearch', summary: 'docs' } },
    { status: 'thinking' }
  ]),
  4000,
  'w4-crew'
)
await page.click('.gb-select')
await page.waitForTimeout(300)
await page.locator('.gb-shell').screenshot({ path: `${shots}/w5-classic.png` })
await page.screenshot({ path: `${shots}/w6-full.png` })
await app.close()
