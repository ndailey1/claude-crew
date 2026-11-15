// Import this first in any script that launches the app: it sets CREW_TEST=1 before the script
// builds the launch env, so the app opens without taking keyboard focus (src/main/testMode.ts).
// CREW_TEST=0 turns it off.
import { appendFileSync, existsSync, realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

// An old checkout without testMode.ts would ignore CREW_TEST and steal focus, so refuse to run.
if (!existsSync(new URL('../src/main/testMode.ts', import.meta.url))) {
  throw new Error(
    'src/main/testMode.ts is missing: this checkout predates the CREW_TEST fix (2bc5803). Update it from main before running any check that launches the app.'
  )
}

process.env.CREW_TEST ??= '1'

// Every launch is logged (time, script, folder, branch) so a focus steal can be traced to the
// run that caused it: tail /tmp/crew-test-launches.log.
try {
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim()
  const script = process.argv[1] ?? 'unknown'
  appendFileSync(
    '/tmp/crew-test-launches.log',
    `${new Date().toISOString()}\t${script}\t${process.cwd()}\t${branch}\tCREW_TEST=${process.env.CREW_TEST}\n`
  )
} catch {
  // Logging must never stop a check.
}

// The scratch-folder guards compare the folder Electron reports with the one the script made.
// On macOS tmpdir() is /var/... but Electron reports /private/var/..., so compare real paths.
export function samePath(a: string, b: string): boolean {
  const real = (p: string): string => {
    try {
      return realpathSync(p)
    } catch {
      return p
    }
  }
  return real(a) === real(b)
}
