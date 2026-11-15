// Behaviour checks for the command palette and shortcuts, live streaming in Chat, attachments
// in the composer and clickable office furniture. Runs against a throwaway userData and sends
// no tasks: stream and log events are faked in the renderer only.
// Run after `npx electron-vite build`: tsx scripts/gaps-check.mts
import { samePath } from './test-env.mts'
import { _electron as electron } from 'playwright'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'

const wanted = process.env.USERDATA ?? join(tmpdir(), 'crew-gaps-check', 'userData')
mkdirSync(wanted, { recursive: true })
// Real path, so a symlinked temp dir (/var -> /private/var on macOS) still matches below.
const userData = realpathSync(wanted)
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
await page.waitForSelector('.cam-canvas')
const send = (event: unknown): Promise<void> =>
  app.evaluate(({ BrowserWindow }, ev) => {
    BrowserWindow.getAllWindows()[0].webContents.send('crew:event', ev)
  }, event)
let failed = 0
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const commsName = async (): Promise<string> =>
  (await page.locator('.comms-name').innerText()).toLowerCase()
const tabOn = (): Promise<string> => page.locator('.tabs button.on').innerText()

// Command palette: Cmd/Ctrl+K opens it, typing narrows it, Enter runs the pick, Escape closes.
await page.keyboard.press(`${mod}+k`)
await page.waitForSelector('.palette-input')
await page.keyboard.type('board open')
check('palette filters', (await page.locator('.palette-item').count()) === 1)
await page.keyboard.press('Enter')
check('palette runs the pick', (await tabOn()).startsWith('Board'), await tabOn())
check('palette closes after a pick', (await page.locator('.palette').count()) === 0)
await page.keyboard.press(`${mod}+k`)
await page.keyboard.press('Escape')
check('Escape closes the palette', (await page.locator('.palette').count()) === 0)

// "Profile: <name>" goes straight to that teammate's settings.
await page.keyboard.press(`${mod}+k`)
await page.keyboard.type('profile: research')
await page.keyboard.press('Enter')
check(
  "the palette opens a teammate's Profile in one step",
  (await tabOn()).startsWith('Profile') && (await commsName()) === 'researcher',
  await tabOn()
)

// ? (Guide) and P (walk the office) work from a focused button too, not only from the page.
await page.locator('.tabs button', { hasText: 'Briefing' }).focus()
await page.keyboard.press('?')
check('? opens Guide with a button focused', (await commsName()) === 'guide', await commsName())
await page.locator('.tabs button', { hasText: 'Chat' }).focus()
await page.keyboard.press('p')
await page.waitForTimeout(300)
check(
  'P walks the office with a button focused',
  (await page.locator('.seg button.on').innerText()) === 'Walk the office'
)
await page.keyboard.press('p')
await page.waitForTimeout(300)

// Cmd/Ctrl+digit picks a teammate by their place in the crew list, from inside a text field too.
const snap = await page.evaluate(() => window.api.snapshot())
const fourth = snap.agents[3].agent
await page.keyboard.press(`${mod}+4`)
check('mod+4 selects the 4th', (await commsName()) === fourth.name.toLowerCase(), await commsName())
await page.locator('.composer textarea').focus()
await page.keyboard.press(`${mod}+1`)
check('mod+1 works while typing', (await commsName()) === 'ceo', await commsName())

// Alt+Y allows the oldest approval. The request is faked, so only the call is observed.
await app.evaluate(({ ipcMain }) => {
  ;(globalThis as { responded?: unknown[] }).responded = []
  ipcMain.removeHandler('crew:respond')
  ipcMain.handle('crew:respond', (_, ...args) => {
    ;(globalThis as { responded?: unknown[] }).responded!.push(args)
  })
})
const request = {
  id: 'req-1',
  toolName: 'Bash',
  input: { command: 'npm test' },
  canAlwaysAllow: true,
  agentId: fourth.id,
  agentName: fourth.name
}
await send({ agentId: fourth.id, type: 'permission', request, requests: [request] })
await page.waitForSelector('.approvals-count')
// On a Mac, Option+N while typing starts an ñ: it is the field's, and answers nothing. (On
// Windows and Linux Alt+letter types nothing, so there it still answers from a field.)
if (process.platform === 'darwin') {
  await page.locator('.composer textarea').focus()
  await page.keyboard.press('Alt+KeyN')
  await page.keyboard.press('Alt+KeyA')
  await page.waitForTimeout(200)
  const typed = await app.evaluate(() => (globalThis as { responded?: unknown[] }).responded)
  check(
    'Option+N and Option+A while typing on a Mac answer nothing',
    JSON.stringify(typed) === '[]',
    JSON.stringify(typed)
  )
  await app.evaluate(() => {
    ;(globalThis as { responded?: unknown[] }).responded = []
  })
  await page.locator('.composer textarea').fill('')
}
await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
await page.keyboard.press('Alt+KeyY')
await page.waitForTimeout(200)
const responded = await app.evaluate(() => (globalThis as { responded?: unknown[] }).responded)
check(
  'Alt+Y allows the oldest approval',
  JSON.stringify(responded) === JSON.stringify([[fourth.id, 'req-1', 'allow', null]]) ||
    JSON.stringify(responded) === JSON.stringify([[fourth.id, 'req-1', 'allow']]),
  JSON.stringify(responded)
)
// A question has its own entry in the palette, which opens the Chat it waits in.
const question = {
  ...request,
  id: 'req-2',
  toolName: 'AskUserQuestion',
  input: {
    questions: [
      {
        question: 'Which colour?',
        header: 'Colour',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false
      }
    ]
  }
}
await send({ agentId: fourth.id, type: 'permission', request: question, requests: [question] })
await page.keyboard.press(`${mod}+1`)
await page.keyboard.press(`${mod}+k`)
await page.keyboard.type('answer')
check(
  'a waiting question has its own palette entry',
  (await page.locator('.palette-item').allInnerTexts()).join() ===
    `Answer ${fourth.name}'s question`,
  (await page.locator('.palette-item').allInnerTexts()).join()
)
await page.keyboard.press('Enter')
check(
  'which opens the Chat it waits in',
  (await commsName()) === fourth.name.toLowerCase(),
  await commsName()
)
await send({ agentId: fourth.id, type: 'permission', request: null, requests: [] })

// Streaming: words show as they arrive; the finished message replaces them.
await page.keyboard.press(`${mod}+4`)
await send({
  agentId: fourth.id,
  type: 'log',
  entry: { kind: 'task', ts: Date.now(), text: 'Say hello' }
})
await send({ agentId: fourth.id, type: 'stream', text: 'Let me think', thinking: true })
await page.waitForSelector('.entry.live.thinking')
await send({ agentId: fourth.id, type: 'stream', text: 'Hel', thinking: false })
await send({ agentId: fourth.id, type: 'stream', text: 'lo there', thinking: false })
await page.waitForSelector('.entry.live:not(.thinking)')
const live = await page.locator('.entry.live .prose').innerText()
check('streamed words join up', live.trim() === 'Hello there', live)
await send({
  agentId: fourth.id,
  type: 'log',
  entry: { kind: 'text', ts: Date.now(), text: 'Hello there, boss.' }
})
await page.waitForSelector('.entry.live', { state: 'detached' })
check(
  'the finished message replaces the live one',
  (await page.locator('.entry.text .prose').last().innerText()).trim() === 'Hello there, boss.'
)

// Attachments: a picked file shows as a chip with its real path; a pasted one is saved first.
await page.locator('.composer input[type=file]').setInputFiles(resolve('package.json'))
const chip = page.locator('.attachment')
await chip.waitFor()
check(
  'a picked file is attached by its path',
  (await chip.getAttribute('title')) === resolve('package.json'),
  (await chip.getAttribute('title')) ?? ''
)
check('attachments alone can be sent', await page.locator('.composer .primary').isEnabled())
await chip.locator('button').click()
check('a chip can be removed', (await page.locator('.attachment').count()) === 0)
await page.locator('.composer textarea').focus()
await page.evaluate(() => {
  const data = new DataTransfer()
  data.items.add(new File([new Uint8Array([1, 2, 3])], 'shot one.png', { type: 'image/png' }))
  document.activeElement!.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
  )
})
await chip.waitFor()
const saved = (await chip.getAttribute('title')) ?? ''
check(
  'a pasted file is saved to the attachments folder',
  saved.startsWith(join(userData, 'attachments')) &&
    saved.endsWith('shot_one.png') &&
    existsSync(saved),
  saved
)
await chip.locator('button').click()
// A picture picked from disk is saved too, so it can be shown to the teammate.
await page.locator('.composer input[type=file]').setInputFiles(resolve('resources/icon.png'))
await chip.waitFor()
const copied = (await chip.getAttribute('title')) ?? ''
check(
  'a picked picture is saved to the attachments folder',
  copied.startsWith(join(userData, 'attachments')) && copied.endsWith('icon.png'),
  copied
)
await chip.locator('button').click()

// Furniture: sweep the map for the tooltips, then click a whiteboard and a desk.
await page.locator('.seg button', { hasText: 'Map' }).click()
await page.waitForTimeout(600)
const canvas = page.locator('.cam-canvas')
const box = (await canvas.boundingBox())!
const spots = new Map<string, [number, number]>()
for (let y = box.y + 4; y < box.y + box.height; y += 12)
  for (let x = box.x + 4; x < box.x + box.width; x += 12) {
    await page.mouse.move(x, y)
    const tip = await canvas.getAttribute('title')
    if (tip && !spots.has(tip)) spots.set(tip, [x, y])
  }
const tips = [...spots.keys()]
check(
  'furniture has tooltips',
  spots.has('Open the Board') && spots.has('Ask Guide'),
  tips.join(', ')
)
await page.mouse.click(...spots.get('Open the Board')!)
check('a whiteboard opens the Board', (await tabOn()).startsWith('Board'), await tabOn())
const config = tips.find((t) => /^Open .+'s Profile$/.test(t))
if (config) {
  const who = config.replace(/^Open (.+)'s Profile$/, '$1').toLowerCase()
  await page.mouse.click(...spots.get(config)!)
  check('a desk opens its owner’s Profile', (await tabOn()).startsWith('Profile'), await tabOn())
  await page.locator('.tabs button', { hasText: 'Chat' }).click()
  check('for the right teammate', (await commsName()) === who, `${await commsName()} vs ${who}`)
} else check('a desk opens its owner’s Profile', false, tips.join(', '))

await app.close()
console.log(failed ? `${failed} check(s) failed` : 'All checks passed')
process.exit(failed ? 1 : 0)
