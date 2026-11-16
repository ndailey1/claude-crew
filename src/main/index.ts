import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { execFile } from 'node:child_process'
import { readdirSync, type Dirent } from 'node:fs'
import { basename, dirname, join, sep } from 'path'
import { fileURLToPath } from 'url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { testMode } from './testMode'
import icon from '../../resources/icon.png?asset'
import { Alerts } from './alerts'
import { pruneAttachments, saveAttachment } from './attachments'
import { openSignIn } from './claudeBinary'
import { listPrompts, removePrompt, savePrompt } from './prompts'
import { listRuns, runCommand, stopAllCommands, stopCommand } from './commands'
import { openPreview } from './preview'
import { transcriptMarkdown } from '../shared/transcript'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { isTeam, type Crew } from './crew'
import { Fleet } from './fleet'
import { repoRoot } from './git'
import { defaultParent, pickedHandoffZips, pickedMaterialFolders, readMaterial } from './project'
import { loadTour, openSite, prepareDemoFolder, revealSite, saveTour, siteStatus } from './tour'
import { attachmentProblem } from './policy'
import { GUIDE_ID } from '../shared/types'
import type {
  AgentPolicy,
  AgentSettings,
  Effort,
  HandoffSpec,
  ImportMode,
  OrgProposal,
  CrewEvent,
  NewAgentInput,
  MaterialInput,
  NewProjectInput,
  SetupPath,
  OfficeLayout,
  PermissionDecision,
  RuleSuggestion,
  ScheduleInput,
  TourState
} from '../shared/types'

let mainWindow: BrowserWindow | null = null
let fleet: Fleet
let alerts: Alerts | null = null

function send(event: CrewEvent): void {
  mainWindow?.webContents.send('crew:event', event)
}

const rendererDir = join(__dirname, '../renderer')
const devUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined

// True only for pages of the app's own renderer (the dev server in dev, out/renderer otherwise).
function isAppUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (devUrl) return u.origin === new URL(devUrl).origin
    return u.protocol === 'file:' && fileURLToPath(u).startsWith(rendererDir + sep)
  } catch {
    return false
  }
}

function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

// The files in a manager's folder as relative paths, for the composer's @ picker: nothing from
// .git or node_modules, and nothing the attachment check refuses (a secret, the production
// checkout). Symlinks are left out, so a link can't lead anywhere else.
// ponytail: capped at the first 2000 files seen, not the best 2000; filter in main if that bites.
const SKIP = new Set(['.git', 'node_modules', '.DS_Store'])
const FILE_CAP = 2000
function listFiles(workdir: string): string[] {
  if (attachmentProblem(basename(workdir), workdir)) return []
  const out: string[] = []
  const walk = (dir: string, rel: string): void => {
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (out.length >= FILE_CAP) return
      const path = join(dir, e.name)
      if (SKIP.has(e.name) || attachmentProblem(e.name, path)) continue
      const name = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(path, name)
      else if (e.isFile()) out.push(name)
    }
  }
  walk(workdir, '')
  return out.sort()
}

// Like ipcMain.handle, but refuses calls from any frame that isn't the app's renderer.
function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAppUrl(event.senderFrame?.url)) throw new Error(`Refused ${channel} from another page`)
    return listener(event, ...args)
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 680,
    show: false,
    // A test run's window never takes keyboard focus (see testMode.ts).
    // It also starts off-screen and fully transparent, so it never flashes mid-screen before a
    // script moves it. Mouse events are ignored too (below), so an invisible window can never
    // swallow the Owner's clicks; Playwright clicks go through CDP and are unaffected.
    ...(testMode ? { focusable: false, x: -6000, y: -6000, opacity: 0 } : {}),
    backgroundColor: '#0d1117',
    // macOS keeps its traffic lights inset in the top bar; Windows and Linux get their own
    // minimise/maximise/close buttons drawn over the top bar's right end (coloured per theme).
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: { color: '#151a2c', symbolColor: '#e4e8f6', height: 52 }
        }),
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      // The Game Boy sound effects play as things happen, not only after a click.
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  if (testMode) mainWindow.setIgnoreMouseEvents(true)
  mainWindow.on('ready-to-show', () => (testMode ? mainWindow?.showInactive() : mainWindow?.show()))
  mainWindow.on('closed', () => (mainWindow = null))
  // The dashboard loads the whole crew when it opens, so only a click on a notification
  // needs to find its way to an agent after that.
  if (focusAgent) {
    const agentId = focusAgent
    focusAgent = null
    mainWindow.webContents.once('did-finish-load', () =>
      setTimeout(() => mainWindow?.webContents.send('crew:focus', agentId), 400)
    )
  }

  mainWindow.webContents.setWindowOpenHandler((details) => {
    openExternal(details.url)
    return { action: 'deny' }
  })
  // Links in agent output must never replace the app; web links open in the browser instead.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    openExternal(url)
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// An agent to show once a window made by showWindow has loaded.
let focusAgent: string | null = null

// Brings the window to the front, making it again when it was closed (on macOS the app keeps
// running without one): the dock icon, a notification click or a second launch of the app.
function showWindow(agentId?: string): void {
  if (!mainWindow) {
    focusAgent = agentId ?? null
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (testMode) {
    mainWindow.showInactive()
  } else {
    mainWindow.show()
    mainWindow.focus()
  }
  if (agentId) mainWindow.webContents.send('crew:focus', agentId)
}

function registerIpc(): void {
  // Every call from the dashboard is for the crew on screen.
  const crew = (): Crew => fleet.shown
  // A send names the crew the window showed; one that arrives just after a switch to another
  // crew (whose teammates may share its ids) is refused instead of going to the wrong crew.
  const onScreen = (crewId?: string): void => {
    if (crewId && crewId !== fleet.shownId)
      throw new Error('The crew on screen just changed, so nothing was sent. Send it again.')
  }
  handle('crew:snapshot', () => crew().snapshot())
  handle(
    'crew:run',
    (
      _,
      id: string,
      prompt: string,
      effort?: Effort,
      handoff?: HandoffSpec,
      model?: string,
      plan?: boolean,
      followUp?: boolean,
      crewId?: string
    ) => {
      onScreen(crewId)
      return crew().run(
        id,
        prompt,
        effort,
        handoff,
        model,
        undefined,
        plan === true,
        followUp === true
      )
    }
  )
  handle('crew:revisePlan', (_, id: string, requestId: string, note: string) =>
    crew().revisePlan(String(id), String(requestId), note)
  )
  handle('crew:slots', (_, n: number) => crew().setSlots(n))
  handle('crew:answer', (_, id: string, requestId: string, answers: unknown) => {
    const clean: Record<string, string> = {}
    if (answers && typeof answers === 'object')
      for (const [q, a] of Object.entries(answers as Record<string, unknown>).slice(0, 4))
        if (typeof a === 'string') clean[q.slice(0, 500)] = a.slice(0, 2000)
    crew().answer(id, requestId, clean)
  })
  handle('crew:stop', (_, id: string) => crew().stop(id))
  handle('crew:reset', (_, id: string) => crew().reset(id))
  handle('history:list', (_, id: string, query?: string) =>
    crew().history(String(id), String(query ?? '').slice(0, 200))
  )
  handle('crew:compact', (_, id: string) => crew().compact(String(id)))
  handle('crew:trophies', (_, list: unknown) => crew().saveTrophies(list))
  // Run buttons: a command a teammate suggested, run in that teammate's folder.
  handle('commands:run', (_, id: string, command: string) => {
    const snap = crew()
      .snapshot()
      .agents.find((s) => s.agent.id === String(id))
    if (!snap || snap.agent.id === GUIDE_ID) throw new Error('That teammate has no folder')
    return runCommand(snap.agent.id, snap.agent.workdir, command)
  })
  handle('commands:stop', (_, runId: string) => stopCommand(String(runId)))
  handle('commands:list', () => listRuns())
  handle('preview:open', (_, url: string) => openPreview(url))
  handle('crew:prStatus', (_, id: string) => crew().prStatus(String(id)))
  handle('crew:fixPr', (_, id: string) => crew().fixPr(String(id)))
  handle('crew:mergePr', (_, id: string) => crew().mergePr(String(id)))
  // The CLAUDE.md in a teammate's folder, read and written only there.
  const claudeMdOf = (id: string): string => {
    const snap = crew()
      .snapshot()
      .agents.find((s) => s.agent.id === String(id))
    if (!snap || snap.agent.id === GUIDE_ID) throw new Error('That teammate has no folder')
    return join(snap.agent.workdir, 'CLAUDE.md')
  }
  handle('crew:claudeMd:get', async (_, id: string) => {
    const path = claudeMdOf(id)
    const text = await readFile(path, 'utf8').catch(() => null)
    return { path, text }
  })
  handle('crew:claudeMd:save', async (_, id: string, text: string) => {
    const body = String(text ?? '')
    if (body.length > 200_000) throw new Error('CLAUDE.md is limited to 200,000 characters here')
    const path = claudeMdOf(id)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  })
  // Export: the teammate's current conversation as a Markdown file, wherever the Owner saves it.
  handle('crew:export', async (_, id: string) => {
    const snap = crew()
      .snapshot()
      .agents.find((s) => s.agent.id === String(id))
    if (!snap) throw new Error('That teammate is gone')
    const day = new Date().toISOString().slice(0, 10)
    const saved = await dialog.showSaveDialog({
      title: `Export ${snap.agent.name}'s conversation`,
      defaultPath: join(app.getPath('documents'), `${snap.agent.name}-${day}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (saved.canceled || !saved.filePath) return null
    await writeFile(saved.filePath, transcriptMarkdown(snap.agent.name, snap.log))
    return saved.filePath
  })
  handle('prompts:list', () => listPrompts())
  handle('prompts:save', (_, text: string) => savePrompt(text))
  handle('prompts:remove', (_, name: string) => removePrompt(String(name)))
  handle('history:search', (_, query: string) =>
    crew().searchConversations(String(query ?? '').slice(0, 200))
  )
  handle('history:get', (_, id: string, pastId: string) =>
    crew().pastConversation(String(id), String(pastId))
  )
  handle('history:resume', (_, id: string, pastId: string) =>
    crew().resumeConversation(String(id), String(pastId))
  )
  handle('history:remove', (_, id: string, pastId: string) =>
    crew().removeConversation(String(id), String(pastId))
  )
  handle(
    'crew:respond',
    (_, id: string, requestId: string, decision: PermissionDecision, rule?: RuleSuggestion) =>
      crew().respond(
        id,
        requestId,
        decision === 'allow' || decision === 'always' ? decision : 'deny',
        rule
      )
  )
  handle('crew:names', () => crew().names())
  handle('crew:policy', (_, id: string, patch: Partial<AgentPolicy>) => crew().setPolicy(id, patch))
  handle('crew:resumeQueue', (_, id: string) => crew().resumeQueue(id))
  handle('crew:clearQueue', (_, id: string) => crew().clearQueue(id))
  // The restart banner's Resume all and Clear: every crew, not just the one on screen.
  handle('crew:settleHeld', (_, resume: boolean) => {
    for (const [, c] of fleet.all) c.settleHeld(resume === true)
  })
  handle('queue:remove', (_, id: string, qid: string) => crew().removeQueued(String(id), qid))
  handle('queue:first', (_, id: string, qid: string) => crew().moveQueuedFirst(String(id), qid))
  handle(
    'crew:redirect',
    (_, id: string, prompt: string, effort?: Effort, model?: string, crewId?: string) => {
      onScreen(crewId)
      return crew().redirect(String(id), prompt, effort, model)
    }
  )
  handle('crew:away', (_, on: boolean) => fleet.setAway(!!on))
  handle('crew:autoBriefing', (_, on: boolean) => crew().setAutoBriefing(!!on))
  handle('crew:dismissDigest', () => crew().dismissDigest())
  handle('crew:approveDenied', (_, itemId: string) => crew().approveDenied(itemId))
  handle('crew:review', (_, id: string) => crew().review(id))
  handle('crew:commit', (_, id: string, message: string) => crew().commit(id, message))
  handle('crew:rebase', (_, id: string) => crew().rebase(id))
  handle('crew:pr', (_, id: string, title: string, body: string) => crew().openPr(id, title, body))
  handle('crew:orphans', () => crew().orphans())
  handle('crew:removeOrphan', (_, orphanId: string) => crew().removeOrphan(orphanId))
  handle('crew:add', (_, input: NewAgentInput) => {
    if (!isTeam(input?.team)) throw new Error('Unknown team')
    return crew().add(input)
  })
  handle('crew:briefing', () => {
    void crew()
      .startBriefing()
      .catch(() => undefined)
  })
  handle('crew:update', (_, id: string, patch: Partial<AgentSettings>) => crew().update(id, patch))
  handle('crew:models', () => crew().models())
  handle('todo:add', (_, text: string, agentId: string | null) =>
    crew().addOwnerTodo(text, typeof agentId === 'string' ? agentId : null)
  )
  handle('todo:start', (_, id: string, when: string) =>
    crew().startTodo(String(id), when === 'free' ? 'free' : 'now')
  )
  handle('todo:set', (_, id: string, status: string) =>
    crew().setTodo(String(id), status === 'done' ? 'done' : 'open')
  )
  handle('todo:remove', (_, id: string) => crew().removeTodo(String(id)))
  handle('schedule:save', (_, input: ScheduleInput) => crew().saveSchedule(input))
  handle('schedule:remove', (_, id: string) => crew().removeSchedule(String(id)))
  handle('schedule:run', (_, id: string) => crew().runScheduleNow(String(id)))
  handle('crew:capabilities', (_, id: string) => crew().capabilities(String(id)))
  handle('crew:git', (_, id: string) => crew().gitStatus(id))
  // The crew that read the folder is the one its import goes to, even if another crew is on
  // screen by the time the Owner hands it over.
  let importing: Crew | null = null
  handle('crew:analyze', (_, repo: string) => (importing = crew()).analyze(repo))
  handle('crew:cancelAnalysis', () => crew().cancelAnalysis())
  handle('crew:import', (_, proposal: OrgProposal, repo: string, mode: ImportMode) =>
    crew().importOrg(proposal, repo, mode === 'new' ? 'new' : 'add')
  )
  handle('crews:switch', (_, id: string) => fleet.show(String(id)))
  handle('crews:rename', (_, id: string, name: string) => fleet.rename(String(id), name))
  handle('crews:remove', (_, id: string) => fleet.remove(String(id)))
  handle('project:new', (_, input: NewProjectInput) => crew().newProject(input))
  handle('project:hire', () => crew().hireTeam())
  handle(
    'project:import',
    (_, proposal: OrgProposal, repo: string, mode: ImportMode, path: SetupPath | null) =>
      (importing ?? crew()).importProject(proposal, repo, mode === 'new' ? 'new' : 'add', path)
  )
  handle('hiring:set', (_, patch: { enabled?: boolean; cap?: number }) => crew().setHiring(patch))
  handle('hiring:remove', (_, hireId: string) => crew().removeHire(String(hireId)))
  handle('project:defaultParent', () => defaultParent())
  handle('project:pickParent', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose where to make the project folder'
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  // The folder of notes to bring into a new project: only folders picked here are accepted.
  handle('project:pickMaterial', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Choose a folder of notes, docs or Claude Code files'
    })
    const folder = result.canceled ? null : (result.filePaths[0] ?? null)
    if (folder) pickedMaterialFolders.add(folder)
    return folder
  })
  // The zip Claude made for "Move a chat from Claude": only zips picked here are accepted.
  handle('project:pickHandoffZip', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Zip file', extensions: ['zip'] }],
      title: 'Choose the zip Claude made'
    })
    const zip = result.canceled ? null : (result.filePaths[0] ?? null)
    if (zip) pickedHandoffZips.add(zip)
    return zip
  })
  // What bringing this in would take, so the dialog can say what is left out before the Owner
  // starts. Throws, in plain words, when there is nothing to read.
  handle('project:previewMaterial', (_, material: MaterialInput) => {
    const read = readMaterial(material)
    const work = read.files.filter((f) => f.work).length
    return { files: read.files.length - work, work, skipped: read.skipped }
  })
  // Only ever the current project's own folder: the renderer can't pass a path.
  handle('project:reveal', async () => {
    const dir = crew().snapshot().project?.dir
    if (dir) await shell.openPath(dir)
  })
  handle('crew:files', (_, id: string) => {
    const a = crew()
      .snapshot()
      .agents.find((s) => s.agent.id === id)
    return a ? listFiles(a.agent.workdir) : []
  })
  handle('crew:dropWorktree', (_, id: string) => crew().dropWorktree(id))
  handle('crew:pickRepo', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Choose a git repository for this agent'
    })
    if (result.canceled || !result.filePaths[0]) return null
    const root = await repoRoot(result.filePaths[0])
    if (!root) throw new Error('That folder is not inside a git repository')
    return root
  })
  // Picks a folder and only returns it (Profile's "Also works in" saves it with the rest).
  handle('crew:pickDir', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Choose another folder this teammate may work in'
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handle('crew:layout', (_, layout: OfficeLayout | null) => crew().setLayout(layout))
  handle('crew:remove', (_, id: string) => crew().remove(id))
  handle('crew:pickWorkdir', async (_, id: string) => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose a working directory for this agent'
    })
    if (result.canceled || !result.filePaths[0]) return null
    crew().setWorkdir(id, result.filePaths[0])
    return result.filePaths[0]
  })
  handle('shell:openPath', (_, path: string) => shell.openPath(path))
  handle('attach:save', (_, name: unknown, data: unknown) => saveAttachment(name, data))
  handle('claude:signIn', () => openSignIn())
  // Claude runs its shell commands through Git Bash on Windows, so it needs Git for Windows.
  handle(
    'system:needsGit',
    () =>
      new Promise<boolean>((resolve) => {
        if (process.platform !== 'win32') return resolve(false)
        execFile('git', ['--version'], (err) => resolve(!!err))
      })
  )
  handle('system:getGit', () => openExternal('https://git-scm.com/download/win'))
  handle('window:titleBar', (_, color: string, symbolColor: string) => {
    if (process.platform === 'darwin' || !mainWindow) return
    const hex = /^#[0-9a-f]{6}$/i
    if (hex.test(color) && hex.test(symbolColor))
      mainWindow.setTitleBarOverlay({ color, symbolColor, height: 52 })
  })

  // Guided tour and its demo project (see tour.ts)
  handle('tour:get', () => loadTour())
  handle('tour:save', (_, patch: Partial<TourState>) => saveTour(patch))
  handle('tour:account', () => fleet.checkPlan())
  handle('tour:prepareDemo', async () => {
    const { dir, git } = await prepareDemoFolder()
    const agentId = crew().setupDemoAgent(dir, git, loadTour().demo?.agentId ?? null)
    const demo = { agentId, dir, git }
    saveTour({ demo }, true)
    return demo
  })
  handle('tour:site', () => siteStatus())
  handle('tour:openSite', () => openSite())
  handle('tour:revealSite', () => revealSite())
}

// One copy of the app at a time: a second launch brings the running one to the front and
// quits, instead of running the same crew twice from the same files. A test launch (say one a
// manager started, which shares this userData) quits without bringing this one forward.
if (testMode) app.dock?.hide()
// A test run must not open a real file dialog either (it would take the keyboard), nor open a
// file, folder or web page through shell (Finder, Terminal or the browser would come to the
// front). Scripts that need a pick or an open replace these with their own stubs, as before.
// Electron shows the page's confirm() and alert() through showMessageBox too, passing a signal
// it aborts once the dialog is answered some other way. Those stay open (with no real box) for
// the script to accept or dismiss, as Playwright does, instead of being answered OK at once.
if (testMode) {
  dialog.showOpenDialog = (async () => ({ canceled: true, filePaths: [] })) as never
  dialog.showSaveDialog = (async () => ({ canceled: true, filePath: '' })) as never
  dialog.showErrorBox = () => {}
  dialog.showMessageBox = (async (...args: unknown[]) => {
    const signal = (args.at(-1) as { signal?: AbortSignal } | undefined)?.signal
    if (signal && !signal.aborted)
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    return { response: 0, checkboxChecked: false }
  }) as never
  shell.openPath = (async () => '') as never
  shell.openExternal = (async () => {}) as never
  shell.showItemInFolder = () => {}
}
const primary = app.requestSingleInstanceLock({ test: testMode })
if (!primary) app.quit()
app.on('second-instance', (_e, _argv, _cwd, data) => {
  if (!(data as { test?: boolean } | null)?.test) showWindow()
})

app.whenReady().then(() => {
  if (!primary) return
  electronApp.setAppUserModelId('com.claudecrew')
  // Pasted files (screenshots) are kept for a month.
  void pruneAttachments()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
    // A show or hide that macOS reports just after a window is gone makes Electron's own
    // listener throw "Object has been destroyed"; a closed window needs none of them.
    window.once('closed', () => {
      for (const event of ['show', 'hide', 'minimize', 'maximize', 'restore'])
        window.removeAllListeners(event)
    })
  })

  fleet = new Fleet(send, (crewId, event) => alerts?.handle(crewId, event))
  // Plan only: learn how this computer bills Claude before any task can start, and re-check.
  void fleet.checkPlan()
  setInterval(() => void fleet.checkPlan(), 15 * 60_000)
  // The daily briefing runs by itself once a day (see Crew.maybeDailyBriefing). Tests set
  // CREW_DAILY_EVERY_MS to check more often.
  const every = Number(process.env.CREW_DAILY_EVERY_MS) || 30 * 60_000
  const daily = (): void => void fleet.maybeDailyBriefings()
  setTimeout(daily, Math.min(20_000, every))
  setInterval(daily, every)
  // Scheduled requests are sent when due: checked every minute, and soon after the app opens
  // for any that came due while it was closed. Tests set CREW_SCHEDULE_EVERY_MS.
  const scheduleEvery = Number(process.env.CREW_SCHEDULE_EVERY_MS) || 60_000
  setTimeout(() => void fleet.runSchedules(), Math.min(15_000, scheduleEvery))
  setInterval(() => void fleet.runSchedules(), scheduleEvery)
  alerts = new Alerts(
    () => mainWindow,
    () => fleet.isAway(),
    // A notification from a crew that isn't on screen puts that crew on screen first.
    (crewId, agentId) => {
      fleet.show(crewId)
      showWindow(agentId)
    },
    // Named in notifications once there is more than one crew.
    (crewId) => (fleet.all.length > 1 ? fleet.name(crewId) : null)
  )
  for (const [id, crew] of fleet.all) alerts.remember(id, crew.snapshot().agents)

  registerIpc()
  createWindow()

  app.on('activate', () => showWindow())
})

// Sessions, queues and the running task are saved so they resume after a restart.
app.on('before-quit', () => {
  stopAllCommands()
  fleet?.shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
