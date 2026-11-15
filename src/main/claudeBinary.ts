import { app, shell } from 'electron'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { NOT_MAC_REASON } from '../shared/claudeBanner'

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

// ---- The installed, Anthropic-signed Claude (plan section 6) ----

// Where Claude's installer puts the `claude` link; the check scripts point it elsewhere.
export const INSTALLED_LINK =
  process.env.CREW_CLAUDE_INSTALLED || join(homedir(), '.local', 'bin', 'claude')
const ANTHROPIC_TEAM = 'Q6L2SF6YDW'

export interface InstalledClaude {
  // The installed program's real path when it passed both checks, else null.
  path: string | null
  version: string | null
  // Why Claude Crew uses its own copy instead, or null.
  reason: string | null
}

const semver = (v: string): number[] => v.split('.').map((n) => parseInt(n, 10) || 0)
export function atLeast(version: string, need: string): boolean {
  const [a, b] = [semver(version), semver(need)]
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}

// The Claude Code version this build's Agent SDK speaks, read from the SDK's own package.json
// (found the way the app loads the SDK, so it works from source and inside app.asar).
export function sdkClaudeVersion(): string {
  const entry = require.resolve('@anthropic-ai/claude-agent-sdk')
  const pkg = join(dirname(entry), 'package.json')
  return String(JSON.parse(readFileSync(pkg, 'utf8')).claudeCodeVersion ?? '')
}

// Checks the program the link points to: at least `need`, and signed by Anthropic. The link's
// real path is what runs, so a session keeps its version when the updater swaps the link.
export function checkInstalled(link: string, need: string): InstalledClaude {
  const fail = (reason: string, version: string | null = null): InstalledClaude => ({
    path: null,
    version,
    reason
  })
  if (process.platform !== 'darwin') return fail(NOT_MAC_REASON)
  if (!existsSync(link)) return fail(`Claude isn't installed at ${link}.`)
  const real = realpathSync(link)
  // The signature first: nothing at that path runs until it is Anthropic's.
  try {
    execFileSync(
      '/usr/bin/codesign',
      [
        '--verify',
        '--strict',
        `-R=anchor apple generic and certificate leaf[subject.OU] = "${ANTHROPIC_TEAM}"`,
        real
      ],
      { timeout: 30_000, stdio: 'ignore' }
    )
  } catch {
    return fail(
      `The installed Claude at ${real} isn't signed by Anthropic (team ${ANTHROPIC_TEAM}).`
    )
  }
  let version: string | null = null
  try {
    const out = execFileSync(real, ['--version'], { timeout: 15_000, encoding: 'utf8' })
    version = /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null
  } catch {
    // reported below
  }
  if (!version) return fail(`Couldn't read the version of the installed Claude at ${real}.`)
  if (!need || !atLeast(version, need))
    return fail(
      `Installed Claude ${version} is older than this build needs (${need}). Run \`claude update\`.`,
      version
    )
  return { path: real, version, reason: null }
}

// Checked once per version (per real path), then reused for every session and for sign-in.
const checked = new Map<string, InstalledClaude>()
export function installedClaude(): InstalledClaude {
  let key = INSTALLED_LINK
  try {
    key = realpathSync(INSTALLED_LINK)
  } catch {
    // missing: checkInstalled says so
  }
  let result = checked.get(key)
  if (!result) {
    let need = ''
    try {
      need = sdkClaudeVersion()
    } catch {
      // checkInstalled refuses an unknown need
    }
    result = checkInstalled(INSTALLED_LINK, need)
    checked.set(key, result)
    if (result.reason) console.warn(`Using Claude Crew's own Claude: ${result.reason}`)
  }
  return result
}

// Options every query() spreads in: the plan-only environment above and the Claude program:
// the installed, Anthropic-signed one when it passes its checks, otherwise Claude Crew's own copy
// (in a packaged app the unpacked one: inside app.asar it can't be executed, spawn ENOTDIR;
// from source the SDK finds it itself).
export function claudeBinary(): {
  pathToClaudeCodeExecutable?: string
  env: Record<string, string>
} {
  const env = planOnlyEnv()
  const installed = installedClaude()
  if (installed.path) return { pathToClaudeCodeExecutable: installed.path, env }
  if (!app.isPackaged) return { env }
  const path = binaryPath()
  return existsSync(path) ? { pathToClaudeCodeExecutable: path, env } : { env }
}

const SIGN_IN_TEXT = [
  'Signing in to Claude: press Return twice to keep the suggested choices, then',
  'approve it in your web browser. Once you are signed in, close this window and',
  'go back to Claude Crew.'
]

// Opens a terminal window running the Claude program sessions use (the installed one when it
// passes its checks), which walks the user through signing in to their Claude account. Mac and
// Windows get a small script (the program's path may have spaces in it).
export async function openSignIn(): Promise<void> {
  const bin = installedClaude().path ?? binaryPath()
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
