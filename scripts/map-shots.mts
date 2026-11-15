// Screenshots of the office map in every camera mode, against a throwaway userData so the
// real crew is never touched. No agent tasks run: working states are faked through the
// world's debug hook. Usage: SIZE=1728x1117 SHOTS=dir USER_DATA=dir tsx scripts/map-shots.mts
import { samePath } from './test-env.mts'
import { _electron as electron, type Page } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentInfo, AgentSnapshot, StaffMember } from '../src/shared/types'

const [width, height] = (process.env.SIZE ?? '1440x900').split('x').map(Number)
const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
const tag = process.env.TAG ?? `${width}`
rmSync(userData, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })

const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    `--user-data-dir=${userData}`,
    '--force-device-scale-factor=2'
  ]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
// Viewport and pixel ratio are emulated over CDP, and shots taken over CDP too: Playwright's
// own viewport emulation and screenshots reset the ratio to 1.
const cdp = await page.context().newCDPSession(page)
const emulate = (deviceScaleFactor: number): Promise<unknown> =>
  cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor,
    mobile: false
  })
await emulate(2)
await page.waitForSelector('.cam-canvas')

// Staff for two managers so the HQ has private offices with desks.
// (No named functions inside evaluate: tsx would wrap them in a __name helper the page lacks.)
const staff = (names: string[]): StaffMember[] =>
  names.map((name, i) => ({
    key: `s${i}`,
    name,
    role: 'Helper',
    instructions: '',
    model: null,
    readOnly: false
  }))
await page.evaluate(
  async ([eng, pm]) => {
    await window.api.updateAgent('engineer', { staff: eng })
    await window.api.updateAgent('product', { staff: pm })
  },
  [staff(['Frontend', 'Backend', 'Tester']), staff(['Writer', 'Analyst'])]
)
await page.evaluate(() => {
  localStorage.setItem('crew.view', 'map')
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
console.log('dpr', await page.evaluate(() => devicePixelRatio), 'size', width, height)

type Status = AgentInfo['status']
const STATES: Record<string, [Status, string?]> = {
  engineer: ['running_tool', 'Bash'],
  researcher: ['thinking'],
  product: ['waiting_approval', 'Write'],
  ops: ['running_tool', 'Read']
}
// Fakes working states in the engine; the app re-syncs only when real agents change.
const fake = async (page: Page): Promise<void> => {
  const snap: { agents: AgentSnapshot[] } = await page.evaluate(() => window.api.snapshot())
  const list: AgentInfo[] = []
  for (const s of snap.agents) {
    const st = STATES[s.agent.id]
    list.push(
      st
        ? {
            ...s.agent,
            status: st[0],
            running: true,
            tool: st[1] ? { name: st[1], summary: 'npm test' } : null
          }
        : s.agent
    )
    s.staff.forEach((a, i) =>
      list.push(
        i % 2 === 0
          ? { ...a, status: 'running_tool', running: true, tool: { name: 'Edit', summary: 'x' } }
          : a
      )
    )
  }
  await page.evaluate((list) => {
    ;(window as unknown as { __crewWorld: { sync(a: AgentInfo[]): void } }).__crewWorld.sync(list)
  }, list)
}
await page.waitForTimeout(1500)
await fake(page)
await page.waitForTimeout(4000)

type Clip = { x: number; y: number; width: number; height: number }
const capture = async (name: string, clip?: Clip | null): Promise<void> => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip ? { clip: { ...clip, scale: 1 } } : {})
  })
  writeFileSync(join(shots, `${tag}-${name}.png`), Buffer.from(data, 'base64'))
}
const shot = (name: string): Promise<void> => capture(name)
const burst = async (name: string, n = 6, gap = 100): Promise<void> => {
  const clip = await page.locator('.cam-canvas').boundingBox()
  for (let i = 0; i < n; i++) {
    await capture(`${name}-${i}`, clip)
    await page.waitForTimeout(gap)
  }
}
const seg = (label: string): Promise<void> => page.click(`.seg button:text-is("${label}")`)
type Debug = { __crewWorld: { last: number; cam: { z: number } } }
// Frames the engine actually rendered in one second. (A string, so tsx can't add helpers.)
const fps = (): Promise<number> =>
  page.evaluate(`new Promise((done) => {
    const w = window.__crewWorld
    const seen = new Set()
    const end = performance.now() + 1000
    const tick = () => {
      seen.add(w.last)
      if (performance.now() < end) requestAnimationFrame(tick)
      else done(seen.size)
    }
    tick()
  })`)
const backing = (): Promise<string> =>
  page.evaluate(() => {
    const c = document.querySelector('.cam-canvas') as HTMLCanvasElement
    return `${devicePixelRatio}x: ${c.width}/${c.clientWidth}`
  })

await shot('1-map')
console.log('backing', await backing())
console.log('map z', await page.evaluate(() => (window as unknown as Debug).__crewWorld.cam.z))
await emulate(1)
await page.waitForTimeout(300)
console.log('after dpr change', await backing())
await emulate(2)
await page.waitForTimeout(300)
console.log('back to', await backing())
await seg('Follow')
await page.waitForTimeout(2500)
await shot('2-follow')
await burst('2-follow-seq')
// Statuses flapping between two rooms: the camera should hold each room for 4 s.
const header = (): Promise<string> => page.locator('.cam-panel .panel-head').innerText()
const cuts: string[] = []
let last = await header()
for (let i = 0; i < 60; i++) {
  if (i % 7 === 0) {
    STATES.engineer = i % 14 ? ['thinking'] : ['running_tool', 'Bash']
    STATES.ops = i % 14 ? ['running_tool', 'Read'] : ['thinking']
    await fake(page)
  }
  await page.waitForTimeout(100)
  const now = await header()
  if (now !== last) cuts.push(`${(i / 10).toFixed(1)}s ${now.split('·')[1]?.trim()}`)
  last = now
}
console.log('follow cuts in 6s of flapping:', cuts)

await seg('Walk the office')
await page.waitForTimeout(1500)
await shot('3-play')
// The composer may hold focus; walking keys only reach the map when nothing else does.
await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
// Out from behind the desk, then to the CEO office's left wall (the office's edge).
const walk = async (key: string, ms: number): Promise<void> => {
  await page.keyboard.down(key)
  await page.waitForTimeout(ms)
  await page.keyboard.up(key)
}
await walk('d', 700)
await walk('s', 900)
await walk('a', 2000)
await page.waitForTimeout(800)
await shot('4-play-edge')
await page.keyboard.down('d')
await burst('4-play-walk', 6, 100)
await page.keyboard.up('d')
await page.keyboard.press('p')
await page.waitForTimeout(500)

await seg('Build')
await page.waitForTimeout(1500)
await shot('5-build')
await seg('Map')
await page.waitForTimeout(1500)

// Follow one agent across the office: frames while they walk, for jitter.
await page.click('.crew-row:has-text("Researcher")')
await page.waitForTimeout(1500)
STATES.researcher = ['running_tool', 'Bash']
await fake(page)
await page.waitForTimeout(150)
await burst('7-agent-walk', 6, 100)
await page.waitForTimeout(2000)
await shot('7-agent')
await seg('Map')
await page.waitForTimeout(1500)

// A mini-game through the invite menu. Nobody asks while a manager is working, so the faked
// work ends first.
for (const id of Object.keys(STATES)) delete STATES[id]
await fake(page)
await page.evaluate(() => {
  ;(window as unknown as { __crewWorld: { nextInviteAt: number } }).__crewWorld.nextInviteAt = 0
})
const play = page.locator('.gb-menu button:text-is("PLAY")')
await play.waitFor({ timeout: 5000 })
await play.click()
await page.waitForSelector('.game-canvas')
await page.waitForTimeout(1500)
await shot('6-game')
const box = await page.locator('.game-canvas').boundingBox()
console.log('game canvas css box', box)
await page.click('button:has-text("Palette")')
await page.waitForTimeout(400)
await shot('6-game-palette')
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// Text box: capped width, and it steps back after a quiet spell.
const box2 = await page.locator('.gb-textbox').boundingBox()
console.log('textbox width', box2?.width)
await page.waitForTimeout(9000)
console.log('textbox after 9s idle:', await page.locator('.gb-textbox').getAttribute('class'))
console.log('calm map fps', await fps(), await fps(), await fps())

// Build: a new room lands flush under the lowest one and the layout still saves.
await seg('Build')
await page.waitForTimeout(800)
await page.click('.build-add button:has-text("+ Hall")')
await page.waitForTimeout(300)
await page.click('.build-actions button:has-text("Save")')
await page.waitForTimeout(600)
console.log('build after + Hall and Save:', await page.locator('.build-status').innerText())
await shot('8-build-added')
await app.close()
