import { useSyncExternalStore } from 'react'
import type { CommandRun } from '../../shared/types'

// Every command run with a Run button, as the main process reports it, for the Run buttons in
// replies and the Terminal view.
let runs: CommandRun[] = []
const listeners = new Set<() => void>()
let started = false

function start(): void {
  if (started) return
  started = true
  const put = (run: CommandRun): void => {
    runs = [...runs.filter((r) => r.id !== run.id), run]
    for (const l of listeners) l()
  }
  window.api.commands.onUpdate(put)
  void window.api.commands.list().then((list) => {
    for (const r of list) if (!runs.some((x) => x.id === r.id)) runs = [...runs, r]
    for (const l of listeners) l()
  })
}

function subscribe(listener: () => void): () => void {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function useCommandRuns(): CommandRun[] {
  return useSyncExternalStore(subscribe, () => runs)
}

// One teammate's runs. By folder as well as id: every crew has a "ceo", each with a folder of
// its own. (A teammate moved to another folder starts a new list.)
export function useRunsOf(agentId: string | undefined, workdir: string): CommandRun[] {
  return useCommandRuns().filter((r) => r.agentId === agentId && r.cwd === workdir)
}

// The command a shell block asks to run: a console transcript keeps only its "$ " lines.
export function commandOf(language: string, text: string): string {
  const body = text.replace(/\n+$/, '')
  if (language === 'console' || language === 'shell-session' || /^\$ /.test(body)) {
    const lines = body
      .split('\n')
      .filter((l) => l.startsWith('$ '))
      .map((l) => l.slice(2))
    if (lines.length) return lines.join('\n')
  }
  return body
}

export const SHELL_LANGUAGES = [
  'bash',
  'sh',
  'shell',
  'zsh',
  'console',
  'shell-session',
  'terminal'
]
