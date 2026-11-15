// build/afterPack.cjs: fails the build when this platform's Agent SDK native package is missing
// (including when the whole @anthropic-ai folder is absent), and drops other platforms' copies.
// Runs the hook on scratch folders. No app launch, no electron-builder.
// Usage: npx tsx scripts/afterpack-check.mts
import { mkdirSync, mkdtempSync, existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Arch } from 'builder-util'

const require = createRequire(import.meta.url)
const afterPack = require('../build/afterPack.cjs').default

let failed = 0
const check = (name: string, ok: boolean): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
}
const rejects = async (p: Promise<unknown>, text: string): Promise<boolean> =>
  p.then(
    () => false,
    (e: Error) => e.message.includes(text)
  )
const resolves = async (p: Promise<unknown>): Promise<boolean> =>
  p.then(
    () => true,
    () => false
  )

const root = mkdtempSync(join(tmpdir(), 'afterpack-check-'))
const context = (platform: string, appOutDir: string): object => ({
  electronPlatformName: platform,
  arch: Arch.x64,
  appOutDir,
  packager: { appInfo: { productFilename: 'Claude Crew' } }
})
const sdkDir = (resources: string): string =>
  join(resources, 'app.asar.unpacked', 'node_modules', '@anthropic-ai')
const missing = 'missing; install it before building'

try {
  const win = join(root, 'win')
  mkdirSync(join(win, 'resources'), { recursive: true })
  check(
    'win32 with no @anthropic-ai folder fails the build',
    await rejects(afterPack(context('win32', win)), missing)
  )

  const mac = join(root, 'mac')
  mkdirSync(join(mac, 'Claude Crew.app', 'Contents', 'Resources'), { recursive: true })
  check(
    'darwin with no @anthropic-ai folder fails the build',
    await rejects(afterPack(context('darwin', mac)), missing)
  )

  const full = join(root, 'full')
  const fullDir = sdkDir(join(full, 'resources'))
  for (const name of [
    'claude-agent-sdk-win32-x64',
    'claude-agent-sdk-darwin-arm64',
    'claude-agent-sdk'
  ])
    mkdirSync(join(fullDir, name), { recursive: true })
  check('win32 with its own package passes', await resolves(afterPack(context('win32', full))))
  check('its own package is kept', existsSync(join(fullDir, 'claude-agent-sdk-win32-x64')))
  check(
    "another platform's package is removed",
    !existsSync(join(fullDir, 'claude-agent-sdk-darwin-arm64'))
  )
  check('the SDK itself is kept', existsSync(join(fullDir, 'claude-agent-sdk')))

  const other = join(root, 'other')
  const otherDir = sdkDir(join(other, 'resources'))
  mkdirSync(join(otherDir, 'claude-agent-sdk-darwin-arm64'), { recursive: true })
  mkdirSync(join(otherDir, 'claude-agent-sdk'), { recursive: true })
  check(
    'win32 without its own package fails the build',
    await rejects(afterPack(context('win32', other)), missing)
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
