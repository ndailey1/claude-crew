import { BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { CommandRun } from '../shared/types'

// Commands the Owner runs with a Run button (a command a teammate suggested): each runs in that
// teammate's folder, in the Owner's own login shell, with its output streamed to the window.
// Nothing is typed: the button is the whole interaction, and Stop ends it.

const MAX_OUTPUT = 200_000
const MAX_RUNS = 100
const runs = new Map<string, { run: CommandRun; child: ChildProcess | null }>()
const dirty = new Set<string>()
let flushing: NodeJS.Timeout | null = null

// Output arrives in many small pieces; the window hears about each run at most ten times a second.
function changed(id: string): void {
  dirty.add(id)
  flushing ??= setTimeout(() => {
    flushing = null
    for (const key of dirty) {
      const entry = runs.get(key)
      if (!entry) continue
      for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send('commands:update', entry.run)
    }
    dirty.clear()
  }, 100)
}

export function listRuns(): CommandRun[] {
  return [...runs.values()].map((e) => e.run)
}

export function runCommand(agentId: string, cwd: string, raw: unknown): CommandRun {
  const command = String(raw ?? '').trim()
  if (!command) throw new Error('There is no command to run')
  if (command.length > 10_000) throw new Error('That command is too long to run from here')
  const run: CommandRun = {
    id: randomUUID(),
    agentId,
    command,
    cwd,
    startedAt: Date.now(),
    endedAt: null,
    exitCode: null,
    output: '',
    stopped: false
  }
  // A login shell, so the PATH is the one the Owner's terminal has (npm, git, brew…).
  const shell = process.env.SHELL || '/bin/zsh'
  // Unbuffered, so a script's output (a server saying where it listens) shows as it happens.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FORCE_COLOR: '0',
    TERM: 'dumb',
    NO_COLOR: '1',
    PYTHON_COLORS: '0',
    PYTHONUNBUFFERED: '1'
  }
  delete env.ELECTRON_RUN_AS_NODE
  // Started from `npm run dev`, the app carries npm's own variables; a terminal wouldn't.
  for (const key of Object.keys(env)) if (key.startsWith('npm_')) delete env[key]
  // Its own process group, so Stop ends everything it started, not just the shell.
  const child = spawn(shell, ['-lc', command], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true
  })
  const add = (chunk: Buffer): void => {
    run.output = (run.output + chunk.toString('utf8')).slice(-MAX_OUTPUT)
    changed(run.id)
  }
  child.stdout?.on('data', add)
  child.stderr?.on('data', add)
  const done = (code: number | null, error?: string): void => {
    if (run.endedAt) return
    if (error) run.output += `\n${error}`
    run.endedAt = Date.now()
    run.exitCode = code
    const entry = runs.get(run.id)
    if (entry) entry.child = null
    changed(run.id)
  }
  child.on('error', (err) => done(null, `Couldn't start it: ${err.message}`))
  child.on('close', (code, signal) => done(code ?? (signal ? 130 : null)))
  runs.set(run.id, { run, child })
  // Only the newest runs are kept; a finished one is the first to go.
  if (runs.size > MAX_RUNS)
    for (const [key, e] of runs)
      if (e.run.endedAt) {
        runs.delete(key)
        break
      }
  changed(run.id)
  return run
}

export function stopCommand(id: string): void {
  const entry = runs.get(String(id))
  if (!entry?.child) return
  const child = entry.child
  entry.run.stopped = true
  signal(child, 'SIGTERM')
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) signal(child, 'SIGKILL')
  }, 3000)
}

// The whole group the command started; the shell alone if the group is already gone.
function signal(child: ChildProcess, sig: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, sig)
  } catch {
    child.kill(sig)
  }
}

// Quitting stops whatever is still running. (Each command has its own process group so Stop can
// end all of it; the flip side is that a crash of the app itself would leave one running.)
process.on('exit', () => stopAllCommands())
export function stopAllCommands(): void {
  for (const e of runs.values()) if (e.child) signal(e.child, 'SIGTERM')
}
