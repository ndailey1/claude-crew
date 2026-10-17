import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// In a packaged app the Agent SDK looks for its native `claude` binary inside app.asar, which is a
// single file and can't be executed (spawn ENOTDIR). electron-builder unpacks the binary next to
// it, so point the SDK there. Spread into every query()'s options; empty when running from source.
export function claudeBinary(): { pathToClaudeCodeExecutable?: string } {
  if (!app.isPackaged) return {}
  const path = join(
    process.resourcesPath,
    'app.asar.unpacked',
    'node_modules',
    '@anthropic-ai',
    `claude-agent-sdk-${process.platform}-${process.arch}`,
    'claude'
  )
  return existsSync(path) ? { pathToClaudeCodeExecutable: path } : {}
}
