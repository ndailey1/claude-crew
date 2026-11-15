// Screenshots of the office floor plan: Map view at 1440×900 and 2560×1440 with the default
// five managers and with nine managers and their staff, plus Follow, walking the office as the Owner
// through doors, and Build mode. Also checks that every station and desk can be walked to
// from the lobby, and prints the map zoom (world pixels → CSS pixels) for each size.
// Runs against a throwaway userData, with the window moved off-screen; no agent tasks run:
// working states are faked through the world's debug hook.
// Usage: SHOTS=dir USER_DATA=dir TAG=after npx tsx scripts/office-shots.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron, type Page } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentInfo, AgentSnapshot, StaffMember, TeamId } from '../src/shared/types'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const userData = process.env.USER_DATA
if (!userData) throw new Error('Set USER_DATA to a scratch folder; refusing to use the real crew')
const tag = process.env.TAG ?? 'office'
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
const tourShown = await page
  .waitForSelector('.tour-layer', { timeout: 10_000 })
  .then(() => true)
  .catch(() => false)
if (tourShown) {
  // Escape asks first; Enter on the prompt leaves.
  await page.keyboard.press('Escape')
  await page.waitForSelector('.tour-menu button:text-is("Leave the tour")')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.tour-layer', { state: 'detached' })
}

const capture = async (name: string): Promise<void> => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(shots, `${tag}-${name}.png`), Buffer.from(data, 'base64'))
}
const reload = async (): Promise<void> => {
  await page.evaluate(() => {
    localStorage.setItem('crew.view', 'map')
    location.hash = 'debug'
    location.reload()
  })
  await page.waitForFunction(() => '__crewWorld' in window)
}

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

// Zoom and sizes of the current camera, plus a walk check: every station and desk must be
// reachable from the lobby door through the office's own step rules.
const report = async (label: string): Promise<void> => {
  const info = await page.evaluate(`(() => {
    const w = window.__crewWorld
    const o = w.office
    const dpr = devicePixelRatio
    const start = o.slots('lobby', 'entrance')[0]
    const seen = new Set([start.x + ',' + start.y])
    const queue = [[start.x, start.y]]
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i]
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const k = (x + dx) + ',' + (y + dy)
        if (!seen.has(k) && o.canStep(x, y, x + dx, y + dy)) { seen.add(k); queue.push([x + dx, y + dy]) }
      }
    }
    const missing = []
    let slots = 0
    for (const r of o.rooms) {
      for (const [station, list] of r.slots) for (const s of list) {
        slots++
        if (!seen.has(s.x + ',' + s.y)) missing.push(r.spec.id + ':' + station + '@' + s.x + ',' + s.y)
      }
      if (r.spec.kind === 'office') {
        const desks = (r.slots.get('desk') || []).length
        if (desks !== (r.spec.seats || 0)) missing.push(r.spec.id + ' has ' + desks + '/' + r.spec.seats + ' desks')
      }
      if (!o.floorTiles(r.spec.id).some(([x, y]) => seen.has(x + ',' + y))) missing.push(r.spec.id + ' unreachable')
    }
    return {
      canvas: [w.view.canvas.width, w.view.canvas.height],
      office: [o.width, o.height],
      tiles: [o.cols, o.rows],
      z: w.cam.z,
      cssPerWorldPx: w.cam.z / dpr,
      rooms: o.rooms.length,
      slots,
      missing
    }
  })()`)
  console.log(label, JSON.stringify(info))
}

await reload()
await page.waitForTimeout(1500)
await fake(page)
await page.waitForTimeout(5000)
await capture('map5-1440')
await report('map5-1440')
await emulate(2560, 1440)
await page.waitForTimeout(3000)
await capture('map5-2560')
await report('map5-2560')
await emulate(1440, 900)

// Nine managers (the default five and four hires), several with staff.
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
  async ([hires, eng, pm, des]) => {
    for (const [name, role, team] of hires)
      await window.api.addAgent({ name, role, team, instructions: '' })
    await window.api.updateAgent('engineer', { staff: eng })
    await window.api.updateAgent('product', { staff: pm })
    await window.api.updateAgent('designer', { staff: des })
  },
  [
    hires,
    staff(['Frontend', 'Backend', 'Tester']),
    staff(['Analyst', 'Editor']),
    staff(['Ux', 'Ui', 'Icons', 'Motion', 'Copy'])
  ] as const
)
await reload()
await page.waitForTimeout(1500)
await fake(page)
await page.waitForTimeout(6000)
await capture('map9-1440')
await report('map9-1440')
await emulate(2560, 1440)
await page.waitForTimeout(3000)
await capture('map9-2560')
await report('map9-2560')
await emulate(1440, 900)
await page.waitForTimeout(1000)

await page.click('.seg button:text-is("Follow")')
await page.waitForTimeout(3000)
await capture('follow')

// Walk the office: the Owner walks out of the CEO office along a real path to the hangout and on to an
// office, through doors, holding the arrow keys like a player would.
await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(1500)
// Walks the CEO up to `steps` tiles toward the middle of a room with arrow-key events (one
// key press per tile, released as soon as the step starts), routing around anyone standing
// in the way. Returns how many tiles are left.
const walk = (room: string, steps: number): Promise<number> =>
  page.evaluate(`(async () => {
    const w = window.__crewWorld
    const o = w.office
    const tiles = o.floorTiles(${JSON.stringify(room)})
    const [gx, gy] = tiles[Math.floor(tiles.length / 2)]
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const key = (type, k) => window.dispatchEvent(new KeyboardEvent(type, { key: k }))
    const route = (c) => {
      const prev = new Map([[c.x + ',' + c.y, null]])
      const queue = [[c.x, c.y]]
      for (let i = 0; i < queue.length; i++) {
        const [x, y] = queue[i]
        if (x === gx && y === gy) break
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const k = (x + dx) + ',' + (y + dy)
          if (prev.has(k) || !o.canStep(x, y, x + dx, y + dy) || w.occupied(x + dx, y + dy, c)) continue
          prev.set(k, [x, y])
          queue.push([x + dx, y + dy])
        }
      }
      const path = []
      for (let at = [gx, gy]; at && prev.has(at.join(',')); at = prev.get(at.join(','))) path.unshift(at)
      return path.slice(1)
    }
    for (let n = 0; n < ${steps}; n++) {
      const c = w.owner
      const path = route(c)
      if (!path.length) return c.x === gx && c.y === gy ? 0 : -1
      const [nx, ny] = path[0]
      const k = nx > c.x ? 'd' : nx < c.x ? 'a' : ny > c.y ? 's' : 'w'
      key('keydown', k)
      let t = 0
      while ((c.nx !== nx || c.ny !== ny) && t++ < 60) await frame()
      key('keyup', k)
      while ((c.x !== c.nx || c.y !== c.ny) && t++ < 120) await frame()
    }
    return route(w.owner).length
  })()`)
await walk('hangout', 6)
await capture('play-1')
await walk('hangout', 6)
await capture('play-2')
console.log('play: tiles left to the hangout', await walk('hangout', 99))
await capture('play-3')
await walk('office-designer', 8)
await capture('play-4')
console.log('play: tiles left to the designer office', await walk('office-designer', 99))
await capture('play-5')

await page.click('.seg button:text-is("Build")')
await page.waitForTimeout(2500)
await capture('build')
await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(1000)
await app.close()
