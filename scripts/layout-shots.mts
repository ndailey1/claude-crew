import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/layout-shots')
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${scratch}`
  ]
})
if (!samePath(await app.evaluate(({ app }) => app.getPath('userData')), scratch)) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')
await page.evaluate(() => {
  localStorage.setItem('crew.view', 'map')
  location.hash = 'debug'
  location.reload()
})
await page.waitForFunction(() => '__crewWorld' in window)
await page.evaluate(() => window.api.setLayout(null))
await page.waitForTimeout(4000)
await page.screenshot({ path: `${shots}/l1-map.png` })

// Screen position (page px) of the centre of a world tile.
async function tileToPage(tx: number, ty: number): Promise<[number, number]> {
  const box = (await page.locator('.cam-canvas').boundingBox())!
  const src = await page.evaluate(() =>
    (
      window as unknown as {
        __crewWorld: { source(): { sx: number; sy: number; sw: number; sh: number } }
      }
    ).__crewWorld.source()
  )
  return [
    box.x + (((tx + 0.5) * 16 - src.sx) / src.sw) * box.width,
    box.y + (((ty + 0.5) * 16 - src.sy) / src.sh) * box.height
  ]
}

await page.click('.seg button:text-is("Build")')
await page.waitForTimeout(1500)
await page.screenshot({ path: `${shots}/l2-build.png` })

// Drag the Product room 4 tiles to the right.
const [fromX, fromY] = await tileToPage(31, 4)
const [toX] = await tileToPage(35, 4)
await page.mouse.move(fromX, fromY)
await page.mouse.down()
await page.mouse.move((fromX + toX) / 2, fromY, { steps: 5 })
await page.mouse.move(toX, fromY, { steps: 5 })
await page.mouse.up()
await page.waitForTimeout(1200)
console.log('[l3] status:', await page.locator('.build-panel').innerText())
await page.screenshot({ path: `${shots}/l3-moved.png` })
await page.click('.build-actions button:has-text("Save")')
await page.waitForTimeout(500)
const saved = await page.evaluate(() =>
  window.api.snapshot().then((s) => s.layout.rooms.find((r) => r.id === 'product'))
)
console.log('[l3] saved product room:', saved)

await page.click('.seg button:text-is("Map")')
await page.waitForTimeout(1500)
const [hx, hy] = await tileToPage(19, 15)
await page.mouse.click(hx, hy)
await page.waitForTimeout(1500)
await page.screenshot({ path: `${shots}/l4-room.png` })

await page.click('.seg button:text-is("Walk the office")')
await page.waitForTimeout(1500)
await page.screenshot({ path: `${shots}/l5-play.png` })

await page.evaluate(() => window.api.setLayout(null))
await app.close()
