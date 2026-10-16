import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { Alerts } from './alerts'
import { Crew, isTeam } from './crew'
import { repoRoot } from './git'
import type {
  AgentSettings,
  Effort,
  ImportMode,
  OrgProposal,
  CrewEvent,
  NewAgentInput,
  OfficeLayout,
  PermissionDecision
} from '../shared/types'

let mainWindow: BrowserWindow | null = null
let crew: Crew
let alerts: Alerts | null = null

function send(event: CrewEvent): void {
  mainWindow?.webContents.send('crew:event', event)
  alerts?.handle(event)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 680,
    show: false,
    backgroundColor: '#0d1117',
    titleBarStyle: 'hiddenInset',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => (mainWindow = null))

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle('crew:snapshot', () => crew.snapshot())
  ipcMain.handle('crew:run', (_, id: string, prompt: string, effort?: Effort) =>
    crew.run(id, prompt, effort)
  )
  ipcMain.handle('crew:stop', (_, id: string) => crew.stop(id))
  ipcMain.handle('crew:reset', (_, id: string) => crew.reset(id))
  ipcMain.handle('crew:respond', (_, id: string, requestId: string, decision: PermissionDecision) =>
    crew.respond(id, requestId, decision)
  )
  ipcMain.handle('crew:add', (_, input: NewAgentInput) => {
    if (!isTeam(input?.team)) throw new Error('Unknown team')
    return crew.add(input)
  })
  ipcMain.handle('crew:briefing', () => {
    void crew.startBriefing().catch(() => undefined)
  })
  ipcMain.handle('crew:update', (_, id: string, patch: Partial<AgentSettings>) =>
    crew.update(id, patch)
  )
  ipcMain.handle('crew:models', () => crew.models())
  ipcMain.handle('crew:git', (_, id: string) => crew.gitStatus(id))
  ipcMain.handle('crew:analyze', (_, repo: string) => crew.analyze(repo))
  ipcMain.handle('crew:cancelAnalysis', () => crew.cancelAnalysis())
  ipcMain.handle('crew:import', (_, proposal: OrgProposal, repo: string, mode: ImportMode) =>
    crew.importOrg(proposal, repo, mode === 'replace' ? 'replace' : 'add')
  )
  ipcMain.handle('crew:dropWorktree', (_, id: string) => crew.dropWorktree(id))
  ipcMain.handle('crew:pickRepo', async () => {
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
  ipcMain.handle('crew:layout', (_, layout: OfficeLayout | null) => crew.setLayout(layout))
  ipcMain.handle('crew:remove', (_, id: string) => crew.remove(id))
  ipcMain.handle('crew:pickWorkdir', async (_, id: string) => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose a working directory for this agent'
    })
    if (result.canceled || !result.filePaths[0]) return null
    crew.setWorkdir(id, result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('shell:openPath', (_, path: string) => shell.openPath(path))
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.claudecrew')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  crew = new Crew(send)
  alerts = new Alerts(() => mainWindow, crew.snapshot().agents)

  registerIpc()
  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => crew?.stopAll())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
