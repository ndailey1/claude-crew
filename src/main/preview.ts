import { BrowserWindow, shell } from 'electron'
import { testMode } from './testMode'

// The preview: a teammate's dev server (or any web page) in a window of its own, opened from a
// Preview button. One window, reused; links that open new windows go to the browser instead.
let win: BrowserWindow | null = null

export function openPreview(raw: unknown): void {
  let url: URL
  try {
    url = new URL(String(raw ?? ''))
  } catch {
    throw new Error("That isn't a web address")
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('Only web pages (http or https) can be previewed')
  // A server listening on every address is reached on this computer as localhost.
  if (url.hostname === '0.0.0.0' || url.hostname === '[::]') url.hostname = 'localhost'
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({
      width: 1100,
      height: 800,
      title: 'Preview',
      backgroundColor: '#ffffff',
      ...(testMode ? { show: false, focusable: false, x: -6000, y: -6000, opacity: 0 } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    if (testMode) win.setIgnoreMouseEvents(true)
    win.webContents.setWindowOpenHandler(({ url: next }) => {
      if (/^https?:\/\//i.test(next)) void shell.openExternal(next)
      return { action: 'deny' }
    })
    win.on('page-title-updated', (e, title) => {
      e.preventDefault()
      win?.setTitle(`Preview · ${title}`)
    })
    win.on('closed', () => (win = null))
  }
  void win.loadURL(url.toString())
  if (testMode) {
    win.showInactive()
  } else {
    win.show()
    win.focus()
  }
}
