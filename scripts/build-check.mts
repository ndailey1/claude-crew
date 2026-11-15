// The office plan and Build mode, without any Claude calls: the generated office is compact
// (2-wide halls, rooms near the size their furniture needs) and valid for every roster, and in
// Build mode a change can be undone and redone, the arrow keys move and resize the selected
// room, any side of it can be dragged to resize, a room dropped near another sticks to it, and
// leaving with changes not saved asks first from every control that leaves.
// Usage: BUILD_TMP=<scratch dir> npx tsx scripts/build-check.mts (after a build)
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { generateHQ, layoutProblem } from '../src/shared/layout'
import type { CrewSnapshot, RoomSpec, TeamId } from '../src/shared/types'

const tmp = process.env.BUILD_TMP
if (!tmp) throw new Error('Set BUILD_TMP to a scratch folder; refusing to use the real crew')
const root = resolve(tmp, 'build-check')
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

// ---- The generated office ----
const TEAM_IDS: TeamId[] = ['engineering', 'product', 'research', 'design', 'ops']
const hq = (managers: number, staff: number): RoomSpec[] =>
  generateHQ(
    Array.from({ length: managers }, (_, i) => ({
      id: `m${i}`,
      name: `M${i}`,
      team: TEAM_IDS[i % 5],
      staff
    }))
  ).rooms
const size = (rooms: RoomSpec[]): [number, number] => [
  Math.max(...rooms.map((r) => r.x + r.w)),
  Math.max(...rooms.map((r) => r.y + r.h))
]
const problems: string[] = []
for (let n = 0; n <= 12; n++)
  for (const staff of [0, 1, 2, 3, 4, 7]) {
    const problem = layoutProblem({ rooms: hq(n, staff) })
    if (problem) problems.push(`${n} managers, ${staff} staff: ${problem}`)
  }
check('every roster gets a usable office', !problems.length, problems)
check(
  'halls are two tiles across',
  hq(9, 2)
    .filter((r) => r.kind === 'hall')
    .every((r) => Math.min(r.w, r.h) === 2)
)
// Before the office was made compact these were 42×19, 46×42 and 58×42.
for (const [n, staff, w, h] of [
  [0, 0, 34, 16],
  [5, 2, 46, 30],
  [9, 2, 46, 40]
]) {
  const [gw, gh] = size(hq(n, staff))
  check(`${n} managers fit in ${w}×${h} tiles`, gw <= w && gh <= h, [gw, gh])
}

// ---- Build mode ----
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
await page.click('.seg button:text-is("Build")')
await page.waitForSelector('.build-panel')
await page.waitForTimeout(600)

type Engine = {
  office: { rooms: { spec: RoomSpec }[] }
  tileAt(fx: number, fy: number): { x: number; y: number }
}
const rooms = (): Promise<RoomSpec[]> =>
  page.evaluate(() =>
    (window as unknown as { __crewWorld: Engine }).__crewWorld.office.rooms.map((r) => r.spec)
  )
const hall = async (): Promise<RoomSpec | undefined> =>
  (await rooms()).find((r) => r.name === 'Hall')
// Where a point of the map (in tiles) is on the page.
const onPage = (tx: number, ty: number): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([tx, ty]) => {
      const engine = (window as unknown as { __crewWorld: Engine }).__crewWorld
      const rect = document.querySelector('.cam-canvas')!.getBoundingClientRect()
      const a = engine.tileAt(0, 0)
      const b = engine.tileAt(1, 1)
      return {
        x: rect.left + ((tx - a.x) / (b.x - a.x)) * rect.width,
        y: rect.top + ((ty - a.y) / (b.y - a.y)) * rect.height
      }
    },
    [tx, ty]
  )
const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
  const a = await onPage(...from)
  const b = await onPage(...to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
  await page.mouse.move(b.x, b.y, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(200)
}
const button = (name: string): ReturnType<typeof page.locator> =>
  page.locator(`.build-panel button:text-is("${name}")`)
const statusText = async (): Promise<string> =>
  (await page.locator('.build-status').count())
    ? await page.locator('.build-status').innerText()
    : ''

const before = (await rooms()).length
check('nothing to undo to begin with', await button('Undo').isDisabled())
await button('+ Hall').click()
await page.waitForTimeout(200)
const added = (await hall())!
check('a new hall is added and selected', (await rooms()).length === before + 1 && !!added)

// Undo and redo, by key and by button.
await page.keyboard.press('ControlOrMeta+z')
await page.waitForTimeout(200)
check('Cmd/Ctrl+Z takes the new hall away again', (await rooms()).length === before)
await page.keyboard.press('ControlOrMeta+Shift+z')
await page.waitForTimeout(200)
check('Shift+Cmd/Ctrl+Z brings it back', (await rooms()).length === before + 1)
await button('Undo').click()
await page.waitForTimeout(200)
check('the Undo button does the same', (await rooms()).length === before)
await button('Redo').click()
await page.waitForTimeout(200)
check('and the Redo button', (await rooms()).length === before + 1)

// Arrow keys: move a tile, and with Shift resize a tile.
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(200)
check('an arrow key moves the selected room a tile', (await hall())!.x === added.x + 1)
await page.keyboard.press('Shift+ArrowDown')
await page.waitForTimeout(200)
check('Shift+arrow makes it a tile bigger', (await hall())!.h === added.h + 1)
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(200)
check(
  "a move that isn't allowed is refused, and says why",
  (await hall())!.y === added.y && (await statusText()).includes('overlaps'),
  await statusText()
)

// Any side resizes: the left side, pulled two tiles right, with the right side staying put.
let h = (await hall())!
await drag([h.x + 0.3, h.y + h.h / 2], [h.x + 2.3, h.y + h.h / 2])
let now = (await hall())!
check(
  'dragging the left side resizes from the left',
  now.x === h.x + 2 && now.w === h.w - 2 && now.y === h.y && now.h === h.h,
  now
)

// Dropped two tiles below where it touches the office, and to the side: it sticks back to the
// room above, and keeps the sideways move.
h = now
await drag([h.x + h.w / 2, h.y + h.h / 2], [h.x + h.w / 2 + 1, h.y + h.h / 2 + 2])
now = (await hall())!
check(
  'a room dropped near another sticks to it',
  now.x === h.x + 1 && now.y === h.y && !(await statusText()),
  [now, await statusText()]
)
await page.screenshot({ path: join(shots, 'build.png') })

// Dropped far from everything: refused, and back where it was.
h = now
await drag([h.x + h.w / 2, h.y + h.h / 2], [h.x + h.w / 2, h.y + h.h / 2 + 6])
now = (await hall())!
check(
  'dropped where it would be cut off, it goes back and says why',
  now.y === h.y && (await statusText()).includes("isn't connected"),
  [now, await statusText()]
)

await button('Save').click()
await page.waitForFunction(() =>
  document.querySelector('.build-status')?.textContent?.includes('Layout saved')
)
const saved = ((await page.evaluate(() => window.api.snapshot())) as CrewSnapshot).layout
check(
  'the edited office saves as a hand-made layout',
  !saved.auto && saved.rooms.some((r) => r.name === 'Hall' && r.x === now.x && r.w === now.w)
)

// Leaving with changes not saved asks first, whichever control would leave; "no" stays.
const asked: string[] = []
page.on('dialog', (d) => {
  asked.push(d.message())
  void d.dismiss()
})
await button('+ Hall').click()
const leaves: [string, () => Promise<unknown>][] = [
  ['the Map button', () => page.click('.seg button:text-is("Map")')],
  [
    'a double-click on a teammate',
    () => page.locator('.crew-row[data-agent="engineer"]').dblclick()
  ],
  ['the You · Owner row', () => page.click('.owner-row')],
  [
    'the command palette',
    async () => {
      await page.keyboard.press('ControlOrMeta+k')
      await page.keyboard.type('whole office')
      await page.keyboard.press('Enter')
    }
  ],
  [
    'See all crews in the crew menu',
    async () => {
      await page.click('.crew-switch')
      await page.click('.crews-campus')
    }
  ]
]
for (const [how, leave] of leaves) {
  const before = asked.length
  await leave()
  await page.waitForTimeout(300)
  check(
    `leaving by ${how} with unsaved changes asks first`,
    asked.length === before + 1 &&
      asked[before].includes('Leave Build mode') &&
      (await button('Discard')
        .isEnabled()
        .catch(() => false)),
    asked.slice(before)
  )
}
await app.close()

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
console.log(`Screenshots: ${shots}`)
process.exit(failed ? 1 : 0)
