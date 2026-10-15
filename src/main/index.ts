import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join, resolve } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AgentSession } from './agent'
import type { AgentEvent, PermissionDecision } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let agent: AgentSession

function send(event: AgentEvent): void {
  mainWindow?.webContents.send('agent:event', event)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 900,
    minWidth: 1080,
    minHeight: 560,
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
  ipcMain.handle('agent:snapshot', () => agent.snapshot())
  ipcMain.handle('agent:run', (_, prompt: string) => {
    if (agent.busy) throw new Error('Agent is already working on a task')
    void agent.run(prompt)
  })
  ipcMain.handle('agent:stop', () => agent.stop())
  ipcMain.handle('agent:reset', () => agent.resetSession())
  ipcMain.handle('agent:respond', (_, requestId: string, decision: PermissionDecision) =>
    agent.respond(requestId, decision)
  )
  ipcMain.handle('agent:pickWorkdir', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose a working directory for this agent'
    })
    if (result.canceled || !result.filePaths[0]) return null
    agent.setWorkdir(result.filePaths[0])
    return result.filePaths[0]
  })
  ipcMain.handle('shell:openPath', (_, path: string) => shell.openPath(path))
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.claudecrew')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const workdir = is.dev
    ? resolve('sandbox/engineer')
    : join(app.getPath('userData'), 'workspaces', 'engineer')

  agent = new AgentSession(
    {
      id: 'engineer',
      name: 'Engineer',
      role: 'Software engineer',
      persona:
        'You are "Engineer", a member of a Claude Crew team managed from a desktop dashboard. ' +
        'The user watches your progress live and approves risky actions from the dashboard. ' +
        'Work autonomously, keep messages short, and end each task with a brief summary of what changed.',
      workdir,
      team: 'engineering'
    },
    send
  )

  registerIpc()
  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => agent?.stop())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
