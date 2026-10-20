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

// Claude Crew runs on the user's Claude plan only. These variables would make the Claude
// program bill an API key or another provider instead, so they never reach it.
const BILLING_VARS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'ANTHROPIC_VERTEX_BASE_URL',
  'ANTHROPIC_FOUNDRY_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_SKIP_BEDROCK_AUTH',
  'CLAUDE_CODE_SKIP_VERTEX_AUTH'
]

export function planOnlyEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && !BILLING_VARS.includes(k)) env[k] = v
  return env
}

// Options every query() spreads in: the plan-only environment above and, in a packaged app, the
// unpacked Claude program (inside app.asar it can't be executed: spawn ENOTDIR). From source the
// SDK finds the program itself.
export function claudeBinary(): {
  pathToClaudeCodeExecutable?: string
  env: Record<string, string>
} {
  const env = planOnlyEnv()
  if (!app.isPackaged) return { env }
  const path = binaryPath()
  return existsSync(path) ? { pathToClaudeCodeExecutable: path, env } : { env }
}

const SIGN_IN_TEXT = [
  'Signing in to Claude: press Return twice to keep the suggested choices, then',
  'approve it in your web browser. Once you are signed in, close this window and',
  'go back to Claude Crew.'
]

// Opens a terminal window running the bundled Claude program, which walks the user through
// signing in to their Claude account, so friends don't have to install Claude Code first.
// Mac and Windows get a small script (the program's path may have spaces in it).
export async function openSignIn(): Promise<void> {
  const bin = binaryPath()
  if (!existsSync(bin))
    throw new Error('The Claude program is missing from this copy of Claude Crew')
  if (process.platform === 'win32') {
    const script = join(app.getPath('temp'), 'claude-crew-sign-in.cmd')
    writeFileSync(
      script,
      [
        '@echo off',
        'cls',
        ...SIGN_IN_TEXT.map((line) => `echo ${line}`),
        'echo.',
        `"${bin}"`,
        ''
      ].join('\r\n')
    )
    // `start "<title>" cmd /k "<script>"`: a console window that stays open afterwards.
    spawn('cmd.exe', ['/c', 'start', 'Claude sign-in', 'cmd.exe', '/k', script], {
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
        SIGN_IN_TEXT.map((line) => `echo "${line}"\n`).join('') +
        `echo\n"${bin.replace(/"/g, '\\"')}"\n`,
      { mode: 0o755 }
    )
    const error = await shell.openPath(script)
    if (error) throw new Error(error)
    return
  }
  spawn('x-terminal-emulator', ['-e', bin], { detached: true, stdio: 'ignore' }).unref()
}
