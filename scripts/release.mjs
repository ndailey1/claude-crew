// One command to build everything to hand out:  npm run release
// Makes the Mac (Apple-Silicon and Intel) and Windows files in dist-release/, named
//   Claude Crew <version> (Mac Apple-Silicon).dmg
//   Claude Crew <version> (Mac Intel).dmg
//   Claude Crew <version> (Windows).zip
import { readFileSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { requireReviewed } from './release-gate.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const out = 'dist-release'
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
  if (r.status !== 0) {
    const why = r.error ? `: ${r.error.message}` : ''
    console.error(`release: "${cmd} ${args.join(' ')}" failed${why}`)
    process.exit(r.status ?? 1)
  }
}

// Refuse to build while any commit since the last release is unreviewed.
requireReviewed(root)

// Old builds in the output folder would be mistaken for this release's files.
if (existsSync(join(root, out))) rmSync(join(root, out), { recursive: true, force: true })

run('node', ['scripts/ensure-sdk.mjs', 'darwin-arm64', 'darwin-x64', 'win32-x64'])
run(npm, ['run', 'build'])

const builds = [
  {
    flags: ['--mac', 'dmg', '--arm64'],
    key: 'dmg',
    file: `Claude Crew ${version} (Mac Apple-Silicon).dmg`
  },
  { flags: ['--mac', 'dmg', '--x64'], key: 'dmg', file: `Claude Crew ${version} (Mac Intel).dmg` },
  { flags: ['--win', 'zip', '--x64'], key: 'win', file: `Claude Crew ${version} (Windows).zip` }
]
for (const b of builds)
  run('npx', [
    'electron-builder',
    ...b.flags,
    `-c.directories.output=${out}`,
    `-c.${b.key}.artifactName=${b.file}`
  ])

console.log('\nrelease: built')
for (const f of readdirSync(join(root, out)).filter((f) => /\.(dmg|zip)$/.test(f)))
  console.log(`  ${out}/${f}`)
