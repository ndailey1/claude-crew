// The Settings window: each setting that moved there (managers at the same time, hiring, office
// colours, technical details, unused working copies) takes effect, and the technical details
// switch is remembered after a relaunch. The ⋯ menu in Comms holds the old buttons, and the crew
// list has no level badge. Throwaway userData under SETTINGS_TMP; sends no tasks.
//   npx electron-vite build && SETTINGS_TMP=/some/scratch npx tsx scripts/settings-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = process.env.SETTINGS_TMP
if (!root) throw new Error('Set SETTINGS_TMP to a scratch folder; refusing to use the real crew')
const wanted = join(root, 'userData')
rmSync(wanted, { recursive: true, force: true })
mkdirSync(wanted, { recursive: true })
const userData = realpathSync(wanted)
const shots = process.env.SHOTS ?? join(root, 'shots')
mkdirSync(shots, { recursive: true })

let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const launch = async (): Promise<{ app: ElectronApplication; page: Page }> => {
  const app = await electron.launch({
    env: { ...process.env, CREW_TOUR: 'off' },
    args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`]
  })
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  if (!samePath(actual, userData)) {
    await app.close()
    throw new Error(`userData is ${actual}, expected ${userData}; refusing to touch the real crew`)
  }
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.cam-canvas')
  return { app, page }
}
const snap = (page: Page): Promise<{ slots: number; hiring: { enabled: boolean; cap: number } }> =>
  page.evaluate(() =>
    (window as unknown as { api: { snapshot: () => Promise<never> } }).api.snapshot()
  )
const openSettings = async (page: Page): Promise<void> => {
  await page.click('button[aria-label="Settings"]')
  await page.waitForSelector('.settings')
}
const field = (page: Page, text: string): ReturnType<Page['locator']> =>
  page.locator('.settings label', { hasText: text }).locator('input, select')

let { app, page } = await launch()

// Top bar: no At once, no ⌘K button, no Campus button; no level badge on crew rows.
const top = await page.locator('.topbar-right').innerText()
check('top bar has no At once', !/At once/.test(top), top.replace(/\s+/g, ' '))
check('crew rows carry no level badge', !/Lv \d/.test(await page.locator('.crew-list').innerText()))

await openSettings(page)
await page.screenshot({ path: `${shots}/settings-1440x900.png` })
const before = await snap(page)
const slots = before.slots === 3 ? 4 : 3
await field(page, 'Managers working at the same time').selectOption(String(slots))
await page.waitForTimeout(300)
check(
  'managers at the same time saves',
  (await snap(page)).slots === slots,
  `${before.slots} → ${slots}`
)

// Controlled by the crew's state, so the box changes when the main process answers.
await field(page, 'Let the crew hire').click()
await page.waitForTimeout(500)
check('Let the crew hire saves', (await snap(page)).hiring.enabled === !before.hiring.enabled)
check(
  'Let the crew hire box follows',
  (await field(page, 'Let the crew hire').isChecked()) === !before.hiring.enabled
)
await field(page, 'Most hires at the same time').fill('5')
await page.waitForTimeout(300)
check(
  'most hires saves',
  (await snap(page)).hiring.cap === 5,
  String((await snap(page)).hiring.cap)
)

const colours = field(page, 'Office colours')
const options = await colours.locator('option').allInnerTexts()
await colours.selectOption({ index: options.length - 1 })
await page.waitForTimeout(300)
const savedPalette = await page.evaluate(() => localStorage.getItem('crew.palette'))
check('office colours saves', savedPalette === String(options.length - 1), `${savedPalette}`)

await field(page, 'Show technical details').check()
await page.screenshot({ path: `${shots}/settings-changed-1440x900.png` })
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check('Escape closes Settings', (await page.locator('.settings').count()) === 0)

// Working copies: Settings closes and the clean-up list opens.
await openSettings(page)
await page.click('.settings button:has-text("Find unused working copies")')
await page.waitForTimeout(500)
check(
  'clean-up opens from Settings',
  (await page.locator('.settings').count()) === 0 &&
    (await page.locator('.orphan-row, .review-panel, [role="dialog"]').count()) > 0
)
await page.screenshot({ path: `${shots}/cleanup-1440x900.png` })
await page.keyboard.press('Escape')
await page.waitForTimeout(300)

// The ⋯ menu holds the old buttons.
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.click('.comms-more')
const menu = await page.locator('.comms-menu').innerText()
for (const b of ['Start fresh', 'History', 'Terminal', 'Export', 'To-do', 'Open folder', 'Remove'])
  check(`⋯ menu has ${b}`, menu.includes(b))
await page.screenshot({ path: `${shots}/comms-menu-1440x900.png` })
await page.keyboard.press('Escape')
const withDetails = await page.locator('.comms-session').count()
check('technical details show the session line', withDetails > 0)

// Relaunch: the technical details switch, the colours and the crew settings stay.
await app.close()
;({ app, page } = await launch())
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.waitForTimeout(300)
check(
  'technical details remembered after relaunch',
  (await page.locator('.comms-session').count()) > 0
)
await openSettings(page)
check('switch still on after relaunch', await field(page, 'Show technical details').isChecked())
check(
  'office colours remembered',
  (await field(page, 'Office colours').inputValue()) === String(options.length - 1)
)
const after = await snap(page)
check('crew settings remembered', after.slots === slots && after.hiring.cap === 5)
await field(page, 'Show technical details').uncheck()
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check(
  'switching details off hides the session line',
  (await page.locator('.comms-session').count()) === 0
)
await app.close()
;({ app, page } = await launch())
await page.locator('.crew-row:not(.sub)', { hasText: 'Engineer' }).first().click()
await page.waitForTimeout(300)
check('off is remembered too', (await page.locator('.comms-session').count()) === 0)

// Remove from the ⋯ menu, the way novice-walk does it: asks first, then takes them off the crew.
page.once('dialog', (d) => void d.accept())
await page.click('.crew-row[data-agent="designer"]')
await page.click('.comms-more')
await page.click('.comms-menu button:has-text("Remove")')
await page.waitForTimeout(800)
check(
  'Remove in the ⋯ menu removes them',
  (await page.locator('.crew-row[data-agent="designer"]').count()) === 0
)
await app.close()

console.log(failed ? `${failed} FAILED` : 'All settings checks passed')
process.exit(failed ? 1 : 0)
