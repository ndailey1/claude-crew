// Installs the Agent SDK's native Claude program for the given platforms, e.g.
//   node scripts/ensure-sdk.mjs win32-x64 darwin-arm64
// npm only installs the copy for the machine it runs on, so building the Windows (or the other
// Mac) app on this machine fails in afterPack without the others. This fetches the exact tarball
// pinned in package-lock.json, checks its hash, and unpacks it into node_modules. It does not
// touch package.json, package-lock.json or any other installed package.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))

for (const platform of process.argv.slice(2)) {
  const name = `claude-agent-sdk-${platform}`
  const key = `node_modules/@anthropic-ai/${name}`
  const entry = lock.packages?.[key]
  if (!entry) throw new Error(`ensure-sdk: ${key} is not in package-lock.json`)
  const dest = join(root, key)
  if (existsSync(join(dest, 'package.json'))) continue
  console.log(`ensure-sdk: installing ${name}@${entry.version}`)

  const res = await fetch(entry.resolved)
  if (!res.ok) throw new Error(`ensure-sdk: ${entry.resolved} answered ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const [algo, expected] = entry.integrity.split('-')
  if (createHash(algo).update(bytes).digest('base64') !== expected)
    throw new Error(`ensure-sdk: ${name} does not match the hash in package-lock.json`)

  const tmp = mkdtempSync(join(tmpdir(), 'ensure-sdk-'))
  try {
    const tgz = join(tmp, 'pkg.tgz')
    await import('node:fs').then((fs) => fs.writeFileSync(tgz, bytes))
    const untar = spawnSync('tar', ['-xzf', tgz, '-C', tmp], { stdio: 'inherit' })
    if (untar.status !== 0) throw new Error('ensure-sdk: could not unpack the package')
    mkdirSync(dirname(dest), { recursive: true })
    renameSync(join(tmp, 'package'), dest) // npm tarballs hold everything under package/
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
