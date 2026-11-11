import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const shots = process.env.SHOTS ?? resolve('sandbox/shots')
const repo = resolve('sandbox/import-test')
rmSync(repo, { recursive: true, force: true })
execFileSync('git', ['clone', '-q', '--local', resolve('.'), repo])

// Never the real crew: a throwaway data folder for this script (SCRIPT_TMP picks where).
const scratch = resolve(process.env.SCRIPT_TMP ?? 'sandbox/.script-userData/import-check')
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off' },
  args: [
    resolve('out/main/index.js'),
    '--force-device-scale-factor=2',
    `--user-data-dir=${scratch}`
  ]
})
const userData = await app.evaluate(({ app }) => app.getPath('userData'))
for (const f of ['crew.json', 'layout.json'])
  if (existsSync(join(userData, f)))
    copyFileSync(join(userData, f), join(userData, `${f}.before-import`))
await app.evaluate(({ dialog }, path) => {
  dialog.showOpenDialog = (async () => ({
    canceled: false,
    filePaths: [path]
  })) as typeof dialog.showOpenDialog
}, repo)

if ((await app.evaluate(({ app }) => app.getPath('userData'))) !== scratch) {
  await app.close()
  throw new Error(`userData is not ${scratch}; refusing to touch the real crew`)
}
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')
await page.click('.head-actions button:has-text("Import")')
await page.click('.import-modal button:has-text("Choose folder")')
await page.click('.import-modal button:has-text("Read the folder")')
const activity = new Set<string>()
const deadline = Date.now() + 360_000
while (Date.now() < deadline && !(await page.locator('.import-card').count())) {
  const line = await page
    .locator('.import-progress .mono')
    .innerText()
    .catch(() => '')
  if (line) activity.add(line)
  if (await page.locator('.import-modal .import-error').count()) break
  await page.waitForTimeout(1000)
}
console.log('[i1] progress samples:', [...activity].slice(0, 6).join(' | '))
console.log(
  '[i1] error:',
  await page
    .locator('.import-modal .import-error')
    .innerText()
    .catch(() => 'none')
)
await page.screenshot({ path: `${shots}/i1-review.png` })
const managers = await page.locator('.import-card').evaluateAll((cards) =>
  cards.map((c) => {
    const inputs = c.querySelectorAll('input')
    return `${(inputs[0] as HTMLInputElement).value} [${(c.querySelector('select') as HTMLSelectElement).value}] ${(inputs[1] as HTMLInputElement).value} · scope ${(inputs[2] as HTMLInputElement).value} · staff ${c.querySelectorAll('.staff-chip').length}`
  })
)
console.log('[i2] project:', await page.locator('.import-project').inputValue())
console.log('[i2] managers:\n  ' + managers.join('\n  '))

await page.check('.import-mode label:has-text("Start a new crew") input')
await page.click('.import-modal button:has-text("Hire")')
await page.waitForSelector('.import-modal', { state: 'detached', timeout: 120_000 })
await page.waitForTimeout(3000)
console.log('[i3] roster:', (await page.locator('.crew-row .crew-name').allInnerTexts()).join(', '))
console.log('[i3] worktrees:\n' + execFileSync('git', ['-C', repo, 'worktree', 'list']).toString())
await page.screenshot({ path: `${shots}/i2-hq.png` })

// Restore the test crew and remove the imported worktrees.
const snap = await page.evaluate(() => window.api.snapshot())
for (const a of snap.agents)
  await page.evaluate((id) => window.api.dropWorktree(id), a.agent.id).catch(() => undefined)
await app.close()
for (const f of ['crew.json', 'layout.json']) {
  const backup = join(userData, `${f}.before-import`)
  if (existsSync(backup)) copyFileSync(backup, join(userData, f))
  rmSync(backup, { force: true })
}
rmSync(repo, { recursive: true, force: true })
