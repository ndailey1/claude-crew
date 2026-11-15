// Screenshots of the managers' looks: the map at two window sizes, a zoomed crop of every
// character, the roster and the Profile look picker. Runs against a throwaway userData, with
// the window moved off-screen so a stray mouse can't change hover states. No agent tasks run:
// working states are faked through the world's debug hook.
// Usage: SHOTS=dir USER_DATA=dir TAG=after npx tsx scripts/looks-shots.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron, type Page } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentInfo, AgentSnapshot, StaffMember, TeamId } from '../src/shared/types'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
const tag = process.env.TAG ?? 'looks'
rmSync(userData, { recursive: true, force: true })
mkdirSync(shots, { recursive: true })

const app = await electron.launch({
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`]
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  win.setPosition(-6000, -6000)
  // Off-screen windows would otherwise stop animating.
  win.webContents.setBackgroundThrottling(false)
})
const cdp = await page.context().newCDPSession(page)
const emulate = (width: number, height: number): Promise<unknown> =>
  cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: false
  })
await emulate(1440, 900)
await page.waitForSelector('.cam-canvas')

// A fresh crew starts the guided tour (shot once, with the default crew); Escape then Enter
// (on the "Leave the tour?" prompt) skips it.
const touring = await page
  .waitForSelector('.tour-layer', { timeout: 10_000 })
  .then(() => true)
  .catch(() => false)
if (touring) {
  await page.waitForTimeout(2500)
  await cdp
    .send('Page.captureScreenshot', { format: 'png' })
    .then(({ data }) => writeFileSync(join(shots, `${tag}-tour.png`), Buffer.from(data, 'base64')))
}
await page.keyboard.press('Escape')
await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
await page.keyboard.press('Enter')
await page.waitForSelector('.tour-layer', { state: 'detached' })

// Nine managers (the default five and four hires), two of them with staff.
const hires: [string, string, TeamId][] = [
  ['Writer', 'Technical writer', 'product'],
  ['QA', 'QA engineer', 'engineering'],
  ['Data', 'Data scientist', 'research'],
  ['Security', 'Security lead', 'ops']
]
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
  async ([hires, eng, pm]) => {
    for (const [name, role, team] of hires)
      await window.api.addAgent({ name, role, team, instructions: '' })
    await window.api.updateAgent('engineer', { staff: eng })
    await window.api.updateAgent('product', { staff: pm })
  },
  [hires, staff(['Frontend', 'Backend', 'Tester']), staff(['Analyst', 'Editor'])] as const
)
await page.evaluate(() => {
  localStorage.setItem('crew.view', 'map')
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)

type Status = AgentInfo['status']
const STATES: Record<string, [Status, string?]> = {
  engineer: ['running_tool', 'Bash'],
  researcher: ['thinking'],
  product: ['waiting_approval', 'Write'],
  ops: ['running_tool', 'Read'],
  qa: ['running_tool', 'Bash'],
  security: ['thinking']
}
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
await page.waitForTimeout(6000)

type Clip = { x: number; y: number; width: number; height: number }
const capture = async (name: string, clip?: Clip | null): Promise<void> => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip ? { clip: { ...clip, scale: 1 } } : {})
  })
  writeFileSync(join(shots, `${tag}-${name}.png`), Buffer.from(data, 'base64'))
}
const box = async (selector: string): Promise<Clip> => {
  const b = await page.locator(selector).first().boundingBox()
  if (!b) throw new Error(`${selector} is not on screen`)
  return b
}

// Every character in a labelled grid, managers first. 'world' cuts them from the world canvas
// (one world pixel each, enlarged 5x); 'view' from the on-screen canvas at the map's own zoom
// (device pixels, enlarged 3x). (A string, so tsx adds no helpers.)
const sheet = async (name: string, from: 'world' | 'view'): Promise<void> => {
  const url: string = await page.evaluate(`(() => {
    const w = window.__crewWorld
    const view = ${JSON.stringify(from)} === 'view'
    const src = view ? w.view.canvas : w.world.canvas
    const z = view ? w.cam.z : 1
    const k = view ? 3 : 5
    const rank = (c) => (c.id === '__owner' ? 0 : c.id === 'ceo' ? 1 : c.info.kind === 'manager' ? 2 : 3)
    const chars = [...w.chars.values()].sort((a, b) => rank(a) - rank(b))
    const cw = Math.round(44 * z), ch = Math.round(46 * z), per = 7
    const out = document.createElement('canvas')
    out.width = per * cw * k
    out.height = Math.ceil(chars.length / per) * (ch * k + 28)
    const g = out.getContext('2d')
    g.fillStyle = '#111'
    g.fillRect(0, 0, out.width, out.height)
    g.imageSmoothingEnabled = false
    g.font = '20px monospace'
    g.fillStyle = '#fff'
    chars.forEach((c, i) => {
      const { px, py } = w.spot(c)
      const [x, y] = view ? w.toScreen(px - 14, py - 18) : [px - 14, py - 18]
      const ox = (i % per) * cw * k, oy = Math.floor(i / per) * (ch * k + 28)
      g.drawImage(src, Math.round(x), Math.round(y), cw, ch, ox, oy, cw * k, ch * k)
      g.fillText(c.name + (c.info.look ? ' · ' + c.info.look : ''), ox + 6, oy + ch * k + 21)
    })
    return out.toDataURL('image/png')
  })()`)
  writeFileSync(join(shots, `${tag}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'))
}

// The screen area (in CSS pixels) with the most managers in it, at the map's own zoom.
const crowded = async (w: number, h: number): Promise<Clip> =>
  page.evaluate(`(() => {
    const world = window.__crewWorld
    const rect = document.querySelector('.cam-canvas').getBoundingClientRect()
    const dpr = devicePixelRatio
    const spots = [...world.chars.values()]
      .filter((c) => c.info.kind === 'manager')
      .map((c) => {
        const { px, py } = world.spot(c)
        const [x, y] = world.toScreen(px + 8, py + 8)
        return { x: rect.left + x / dpr, y: rect.top + y / dpr }
      })
    let best = null, most = -1
    for (const s of spots) {
      const x = Math.max(rect.left, Math.min(s.x - ${w} / 2, rect.right - ${w}))
      const y = Math.max(rect.top, Math.min(s.y - ${h} / 2, rect.bottom - ${h}))
      const n = spots.filter((o) => o.x > x && o.x < x + ${w} && o.y > y && o.y < y + ${h}).length
      if (n > most) { most = n; best = { x, y, width: ${w}, height: ${h} } }
    }
    return best
  })()`)

await capture('map-1440')
await capture('map-1440-zoom', await crowded(520, 320))
await sheet('characters', 'world')
await sheet('characters-map-zoom', 'view')
console.log(
  'map zoom',
  await page.evaluate(
    () => (window as unknown as { __crewWorld: { cam: { z: number } } }).__crewWorld.cam.z
  )
)
await capture('roster', await box('.crew-panel'))

// Classic (green Game Boy) palette, where every colour is one of four shades.
await page.evaluate(() => {
  localStorage.setItem('crew.palette', '1')
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1500)
await fake(page)
await page.waitForTimeout(6000)
await capture('map-1440-classic-zoom', await crowded(520, 320))
await sheet('characters-classic', 'view')
await page.evaluate(() => {
  localStorage.setItem('crew.palette', '0')
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.waitForTimeout(1500)
await fake(page)

await emulate(2560, 1440)
await page.waitForTimeout(6000)
await capture('map-2560')
await capture('map-2560-zoom', await crowded(700, 420))
await sheet('characters-2560', 'view')
await emulate(1440, 900)
await page.waitForTimeout(1000)

// Chat header and the Profile look picker for one of the hires.
await page.click('.crew-row:has-text("QA")')
await page.waitForTimeout(500)
await capture('comms', await box('.comms-agent'))
await page.click('.tabs button:has-text("Profile")')
await page.click('[data-section="Identity & look"] .config-card-head')
await page.waitForTimeout(300)
await capture('config', await box('[data-section="Identity & look"]'))
const looks = page.locator('[data-section="Identity & look"] .swatches').nth(1)
if (await looks.count()) {
  await looks.locator('.swatch').nth(9).click()
  await page.click('.config-form button[type="submit"]')
  await page.waitForTimeout(800)
  const saved: { agents: AgentSnapshot[] } = await page.evaluate(() => window.api.snapshot())
  console.log(
    'QA look after picking #10:',
    saved.agents.find((a) => a.agent.id === 'qa')?.settings.look
  )
  await capture('config-picked', await box('[data-section="Identity & look"]'))
}
const snap: { agents: AgentSnapshot[] } = await page.evaluate(() => window.api.snapshot())
console.log(
  snap.agents
    .map((a) => `${a.agent.name}: ${a.settings.look} (accent ${a.agent.accent})`)
    .join('\n')
)
await app.close()
