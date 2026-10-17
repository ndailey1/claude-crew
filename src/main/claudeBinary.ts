import { app, shell } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The Agent SDK's native `claude` program for this platform (claude.exe on Windows). In a packaged
// app electron-builder unpacks it next to app.asar; from source it sits in node_modules.
function binaryPath(): string {
  const base = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath()
  return join(
    base,
    'node_modules',
    '@anthropic-ai',
    `claude-agent-sdk-${process.platform}-${process.arch}`,
    process.platform === 'win32' ? 'claude.exe' : 'claude'
  )
}

// In a packaged app the SDK looks for that program inside app.asar, which is a single file and
// can't be executed (spawn ENOTDIR), so point it at the unpacked copy. Spread into every query()'s
// options; empty when running from source, where the SDK finds it itself.
export function claudeBinary(): { pathToClaudeCodeExecutable?: string } {
  if (!app.isPackaged) return {}
  const path = binaryPath()
  return existsSync(path) ? { pathToClaudeCodeExecutable: path } : {}
}

// Opens a terminal window running the bundled Claude program, which walks the user through
// signing in to their Claude account, so friends don't have to install Claude Code first.
export async function openSignIn(): Promise<void> {
  const bin = binaryPath()
  if (!existsSync(bin))
    throw new Error('The Claude program is missing from this copy of Claude Crew')
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', 'Claude sign-in', 'cmd', '/k', bin], {
      detached: true,
      stdio: 'ignore'
    }).unref()
    return
  }
  if (process.platform === 'darwin') {
    const script = join(app.getPath('temp'), 'claude-crew-sign-in.command')
    writeFileSync(
      script,
      '#!/bin/sh\nclear\n' +
        'echo "Signing in to Claude: press Return twice to keep the suggested choices, then"\n' +
        'echo "approve it in your web browser. Once you are signed in, close this window and"\n' +
        'echo "go back to Claude Crew."\necho\n' +
        `"${bin.replace(/"/g, '\\"')}"\n`,
      { mode: 0o755 }
    )
    const error = await shell.openPath(script)
    if (error) throw new Error(error)
    return
  }
  spawn('x-terminal-emulator', ['-e', bin], { detached: true, stdio: 'ignore' }).unref()
}
