// "Bring in your Claude work", live on your Claude plan: in New project the step is folded away
// (MODE=skip leaves it alone and checks nothing changes); MODE=bring (default) pastes notes and
// picks a folder (the folder dialog is stubbed), then Start planning copies them into
// <project>/.crew/imported, and the CEO saves a Background first (shown on the project and
// opening CLAUDE.md once hired) and then asks its first question. The check prints that first
// question so you can see what it still asks. Stops there. Throwaway userData and projects
// folder (CREW_PROJECTS_DIR), window off-screen.
// MODE=move tries "Move a chat from Claude": copies the handoff prompt, chooses a zip (stubbed
// dialog) holding a HANDOFF.md and more files than the caps allow, checks the dialog says how many
// were left out, then Start planning and the CEO reads HANDOFF.md first.
//   npx electron-vite build && PROJECT_TMP=<scratch> [MODE=skip] npx tsx scripts/bring-in-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AgentSnapshot, CrewSnapshot } from '../src/shared/types'

const skip = process.env.MODE === 'skip'
const move = process.env.MODE === 'move'
const tmp = process.env.PROJECT_TMP
if (!tmp) throw new Error('Set PROJECT_TMP to a scratch folder; refusing to use the real crew')
const userData = join(tmp, 'userData')
const projects = join(tmp, 'projects')
const shots = join(tmp, 'shots')
const notes = join(tmp, 'my-notes')
rmSync(tmp, { recursive: true, force: true })
for (const d of [userData, projects, shots, join(notes, 'memory')])
  mkdirSync(d, { recursive: true })
writeFileSync(
  join(notes, 'CLAUDE.md'),
  "# Rosa's bakery\nRosa Delgado owns a small bakery, Rosa's Rolls, in Tucson. She is not technical. " +
    'The website is for her customers: the menu, opening hours (Tue-Sun 7am to 2pm), and a contact ' +
    'form. Tone: warm and friendly, no jargon. Colours: cream and terracotta. Must-haves: a phone ' +
    'number people can tap, works on phones. Avoid: online payments, stock photos, popups. She wants ' +
    'to finish within two weeks, and one builder on the cheaper model is enough.\n'
)
writeFileSync(join(notes, 'memory', 'MEMORY.md'), '- Rosa prefers short answers and plain words.\n')
const zip = join(tmp, 'chat.zip')
if (move) {
  const chat = join(tmp, 'chat')
  mkdirSync(chat, { recursive: true })
  writeFileSync(
    join(chat, 'HANDOFF.md'),
    "# Goal\nA website for Rosa's Rolls, a Tucson bakery, for her customers.\n# Decisions so far\n" +
      'Warm friendly tone, cream and terracotta, no online payments, no stock photos.\n# Current ' +
      'state\nA menu draft exists (menu.md). Nothing is built.\n# Open questions\nDoes she want a ' +
      'contact form or just a phone number?\n# Next steps\nSketch the home page.\n# Files\n' +
      'menu.md: the draft menu.\n'
  )
  writeFileSync(join(chat, 'menu.md'), 'Cinnamon rolls, sourdough, baguettes.')
  writeFileSync(join(chat, 'index.html'), '<h1>Rosa&apos;s Rolls</h1>')
  mkdirSync(join(chat, 'css'), { recursive: true })
  writeFileSync(join(chat, 'css', 'style.css'), 'body { background: #f5ead6; }')
  for (let i = 0; i < 44; i++) writeFileSync(join(chat, `extra-${i}.md`), `extra note ${i}`)
  execFileSync('zip', ['-qr', zip, '.'], { cwd: chat })
}
const app = await electron.launch({
  env: { ...process.env, CREW_TOUR: 'off', CREW_TEST: '1', CREW_PROJECTS_DIR: projects },
  args: [resolve('out/main/index.js'), `--user-data-dir=${userData}`],
  cwd: userData
})
const actual = await app.evaluate(({ app }) => app.getPath('userData'))
if (!samePath(actual, userData)) {
  await app.close()
  throw new Error(`userData is ${actual}; refusing to touch the real crew`)
}
await app.evaluate(
  ({ BrowserWindow, dialog }, [notesDir, zipFile]) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setPosition(-6000, -6000)
    win.webContents.setBackgroundThrottling(false)
    dialog.showOpenDialog = (async (_w: unknown, o: { properties?: string[] }) => ({
      canceled: false,
      filePaths: [o?.properties?.includes('openFile') ? zipFile : notesDir]
    })) as never
  },
  [notes, zip]
)
const page = await app.firstWindow()
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForSelector('.cam-canvas')

let failures = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}
const snap = (): Promise<CrewSnapshot> => page.evaluate(() => window.api.snapshot())
const agentOf = async (id: string): Promise<AgentSnapshot | undefined> =>
  (await snap()).agents.find((a) => a.agent.id === id)
async function waitFor<T>(what: string, probe: () => Promise<T>, ms = 240_000): Promise<T | null> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await probe()
    if (v) return v
    await page.waitForTimeout(1000)
  }
  console.log(`  (timed out waiting for ${what})`)
  return null
}

await page.click('button.new-project-button:has-text("New project")')
await page.waitForSelector('[role="dialog"][aria-label="New project"]')
const bring = page.locator('details.bring-in')
check(
  'the step is there and folded away by default',
  (await bring.count()) === 1 && !(await bring.evaluate((e) => (e as HTMLDetailsElement).open))
)
await page.fill('.new-project input', "Rosa's Rolls")
await page.fill('.new-project textarea >> nth=0', 'A website for my bakery')
if (move) {
  await page.click('details.bring-in > summary')
  check(
    'the step offers Move a chat from Claude',
    (await page.locator('.bring-in-chat strong:text-is("Move a chat from Claude")').count()) === 1
  )
  await page.click('.bring-in-chat button:has-text("Copy handoff prompt")')
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')
  check(
    'Copy handoff prompt puts the prompt on the clipboard',
    clip.includes('HANDOFF.md') && clip.includes('# Next steps'),
    clip.slice(0, 80)
  )
  await page.click('.bring-in-chat button:has-text("Choose zip")')
  await page.waitForSelector('.bring-in-skipped', { timeout: 10_000 }).catch(() => undefined)
  const msgs = await page.locator('.bring-in-skipped').allTextContents()
  const left = msgs.find((t) => /left out/.test(t)) ?? ''
  check(
    'the dialog says 6 files were left out and 40 are read',
    /6 files were left out/.test(left) && /other 40/.test(left),
    left
  )
  check(
    'the dialog says 2 code files will be copied',
    msgs.some((t) => /2 code, text or data files/.test(t)),
    msgs.join(' | ')
  )
  await page.screenshot({ path: join(shots, '1-move.png') })
} else if (!skip) {
  await page.click('details.bring-in > summary')
  check('opening it shows the tips', (await page.locator('.bring-in-tips').count()) === 1)
  await page.click('.bring-in-tips > summary')
  const tips = (await page.textContent('.bring-in-tips')) ?? ''
  check(
    'the tips say how to copy memory and Project instructions',
    /Settings → Your\s*Claude → Manage/.test(tips.replace(/\s+/g, ' ')) &&
      /instructions/.test(tips),
    tips
  )
  await page.fill('.bring-in textarea', 'Rosa likes things done by Friday. Please keep it simple.')
  await page.click('.bring-in button:has-text("Choose folder")')
  check(
    'the picked folder is shown',
    await page
      .locator('.bring-in .mono', { hasText: notes })
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false
      )
  )
}
await page.click('.setup-choice label:has-text("Planning session")')
await page.screenshot({ path: join(shots, '1-dialog.png') })
await page.click('button:text-is("Start planning")')
await page.waitForSelector('[role="dialog"][aria-label="New project"]', {
  state: 'detached',
  timeout: 30_000
})

const after = await snap()
const dir = after.project?.dir ?? ''
const imported = join(dir, '.crew', 'imported')
if (skip) {
  check('skipping brings in nothing', !after.project?.material && !existsSync(join(dir, '.crew')))
} else if (move) {
  check(
    'the 40 files that fit were counted',
    after.project?.material?.files === 40 && after.project.material.skipped === 6,
    JSON.stringify(after.project?.material)
  )
  check(
    'HANDOFF.md was copied into the project',
    existsSync(join(imported, 'from-chat', 'HANDOFF.md'))
  )
  check('2 working files were counted', after.project?.material?.work === 2)
  check(
    'the code files are in the project folder itself, folders kept',
    existsSync(join(dir, 'index.html')) && existsSync(join(dir, 'css', 'style.css'))
  )
  check(
    'and committed, so every manager has them',
    execFileSync('git', ['ls-files'], { cwd: dir, encoding: 'utf8' })
      .split('\n')
      .includes('css/style.css')
  )
  const bg = await waitFor(
    'the CEO to save a Background',
    async () => (await snap()).project?.background
  )
  check('the CEO saved a Background', !!bg, bg ?? '')
  check('the Background comes from the handoff', /Rosa|bakery/i.test(bg ?? ''), bg ?? '')
  console.log(`\nBackground:\n${bg}\n`)
} else {
  check(
    'two files plus pasted notes were counted',
    after.project?.material?.files === 3,
    JSON.stringify(after.project?.material)
  )
  check(
    'the notes were copied into the project',
    existsSync(join(imported, 'from-folder', 'CLAUDE.md')) &&
      existsSync(join(imported, 'pasted-notes.md'))
  )
  check(
    'the originals are untouched',
    readFileSync(join(notes, 'CLAUDE.md'), 'utf8').startsWith("# Rosa's bakery")
  )
  const bg = await waitFor(
    'the CEO to save a Background',
    async () => (await snap()).project?.background
  )
  check('the CEO saved a Background', !!bg, bg ?? '')
  console.log(`\nBackground:\n${bg}\n`)
}
const ask = await waitFor('the CEO to ask its first question', async () => {
  const ceo = await agentOf('ceo')
  const q = ceo?.permissions.find((p) => p.toolName === 'AskUserQuestion')
  return q ? JSON.stringify(q.input, null, 1) : null
})
check('the CEO still goes on to ask', !!ask)
if (!skip) {
  const ceo = await agentOf('ceo')
  const said = [
    ...(ceo?.log ?? []).flatMap((e) => (e.kind === 'text' ? [e.text] : [])),
    ceo?.live?.text ?? '',
    ask ?? ''
  ].join('\n')
  check(
    'the CEO confirmed back what it understood before asking',
    /here is what i understood/i.test(said),
    said.slice(0, 300)
  )
}
console.log(`\nFirst question(s):\n${ask}\n`)
await page.screenshot({ path: join(shots, '2-planning.png') })
await app.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
