// "Bring in your Claude work", the optional step of New project: pasted text or a picked folder
// is read (text files only, with caps), copied into <project>/.crew/imported and kept out of git;
// the CEO's prompt carries it with the order to save a Background first; the Background opens
// the project notes (CLAUDE.md); and with nothing brought in everything is as before.
// Usage: TMPDIR=/private/tmp/ CREW_TEST=1 npx tsx scripts/material-check.mts
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MATERIAL_LIMITS,
  makeProjectFolder,
  pickedMaterialFolders,
  planningPrompt,
  readMaterial,
  storedProject,
  writeMaterial,
  writePlan
} from '../src/main/project'
import type { ProjectState } from '../src/shared/types'

let failed = 0
const check = (label: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `  — ${detail}` : ''}`)
}
const throws = (fn: () => unknown): string => {
  try {
    fn()
    return ''
  } catch (e) {
    return (e as Error).message
  }
}
const tmp = mkdtempSync(join(tmpdir(), 'material-'))
const put = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

// ---- Reading ----
const none = readMaterial(undefined)
check('nothing brought in reads as nothing', none.files.length === 0 && none.skipped === 0)
const pasted = readMaterial({ text: '  I run a bakery.  ' })
check(
  'pasted text becomes pasted-notes.md, trimmed',
  pasted.files.length === 1 &&
    pasted.files[0].name === 'pasted-notes.md' &&
    pasted.files[0].text === 'I run a bakery.'
)
check('blank pasted text is nothing', readMaterial({ text: '   \n ' }).files.length === 0)

const notes = join(tmp, 'notes')
put(join(notes, 'zeta.md'), 'z notes')
put(join(notes, 'CLAUDE.md'), 'claude rules')
put(join(notes, '.claude', 'memory', 'MEMORY.md'), 'memory index')
put(join(notes, 'docs', 'plan.txt'), 'plan text')
put(join(notes, 'node_modules', 'x', 'README.md'), 'junk')
put(join(notes, '.git', 'NOTES.md'), 'junk')
put(join(notes, '.secret', 'a.md'), 'junk')
put(join(notes, 'photo.png'), 'not text')
put(join(notes, 'export.json'), '{"chats":[]}')
put(join(notes, 'empty.md'), '  ')
put(join(notes, 'binary.md'), 'a\0b')
symlinkSync(join(tmp, 'elsewhere'), join(notes, 'link.md'))
put(join(tmp, 'elsewhere'), 'outside the folder')
check(
  'a folder that was not picked is refused',
  /Pick the folder again/.test(throws(() => readMaterial({ folder: notes })))
)
pickedMaterialFolders.add(notes)
check(
  'a relative path is refused',
  /Pick the folder again/.test(throws(() => readMaterial({ folder: 'notes' })))
)
const read = readMaterial({ folder: notes, text: 'pasted too' })
const names = read.files.map((f) => f.name)
check(
  'pasted text first, then CLAUDE.md, memory, the rest in order',
  names.join() ===
    [
      'pasted-notes.md',
      'from-folder/CLAUDE.md',
      'from-folder/.claude/memory/MEMORY.md',
      'from-folder/docs/plan.txt',
      'from-folder/zeta.md'
    ].join(),
  names.join()
)
check('nothing skipped when all fits', read.skipped === 0)

const empty = join(tmp, 'empty')
put(join(empty, 'pic.png'), 'x')
pickedMaterialFolders.add(empty)
check(
  'a folder with nothing to read says so in plain words',
  /no notes the CEO can read/.test(throws(() => readMaterial({ folder: empty })))
)
const gone = join(tmp, 'gone')
pickedMaterialFolders.add(gone)
check(
  'a folder that vanished says so',
  /is gone/.test(throws(() => readMaterial({ folder: gone })))
)

// Caps: one file's length, the file count and the total are limited, and the rest is counted.
const big = join(tmp, 'big')
put(join(big, 'a-long.md'), 'x'.repeat(MATERIAL_LIMITS.fileChars + 500))
for (let i = 0; i < MATERIAL_LIMITS.files + 5; i++)
  put(join(big, `n${String(i).padStart(3, '0')}.md`), 'note')
pickedMaterialFolders.add(big)
const capped = readMaterial({ folder: big })
const MARK = '\n\n[The rest of this file was too long to bring in.]'
const long = capped.files.find((f) => f.name.endsWith('a-long.md'))?.text ?? ''
check(
  'a long file is cut at the per-file limit and says so',
  long === 'x'.repeat(MATERIAL_LIMITS.fileChars) + MARK,
  `${long.length} chars`
)
check(
  'no more files than the limit; the rest are counted as skipped',
  capped.files.length === MATERIAL_LIMITS.files && capped.skipped === 6,
  `${capped.files.length} files, ${capped.skipped} skipped`
)
const heavy = join(tmp, 'heavy')
for (let i = 0; i < 6; i++) put(join(heavy, `h${i}.md`), 'y'.repeat(MATERIAL_LIMITS.fileChars))
pickedMaterialFolders.add(heavy)
const hv = readMaterial({ folder: heavy })
check(
  'the total is limited too',
  hv.files.reduce((n, f) => n + f.text.length, 0) <= MATERIAL_LIMITS.totalChars && hv.skipped >= 1,
  `${hv.files.length} files, ${hv.skipped} skipped`
)
const withPaste = readMaterial({ folder: big, text: 'pasted' })
check(
  'pasted text counts toward the file limit',
  withPaste.files.length === MATERIAL_LIMITS.files && withPaste.skipped === 7,
  `${withPaste.files.length} files, ${withPaste.skipped} skipped`
)
const sum = (m: { files: { text: string }[] }): number =>
  m.files.reduce((n, f) => n + f.text.length, 0)
const hvPaste = readMaterial({ folder: heavy, text: 'p'.repeat(100_000) })
check(
  'pasted text and the folder together stay within the total',
  sum(hvPaste) <= MATERIAL_LIMITS.totalChars && hvPaste.files.length > 1,
  `${sum(hvPaste)} chars in ${hvPaste.files.length} files`
)
const fullPaste = readMaterial({ folder: heavy, text: 'p'.repeat(MATERIAL_LIMITS.totalChars + 9) })
check(
  'a paste that fills the total leaves the folder counted as skipped',
  fullPaste.files.length === 1 &&
    fullPaste.skipped === 6 &&
    sum(fullPaste) <= MATERIAL_LIMITS.totalChars,
  `${fullPaste.files.length} files, ${fullPaste.skipped} skipped`
)
const huge = join(tmp, 'huge')
put(join(huge, 'huge.txt'), 'h'.repeat(5_000_000))
pickedMaterialFolders.add(huge)
const hg = readMaterial({ folder: huge }).files[0]?.text ?? ''
check(
  'a 5 MB file gives only the per-file limit, with the marker',
  hg.length <= MATERIAL_LIMITS.fileChars + MARK.length && hg.endsWith(MARK),
  `${hg.length} chars`
)

// ---- Copying into a real new project ----
const parent = join(tmp, 'projects')
const made = await makeProjectFolder('Bakery', 'A site', parent)
writeMaterial(made.dir, read.files, made.git)
check(
  'files are copied under .crew/imported',
  existsSync(join(made.dir, '.crew', 'imported', 'pasted-notes.md')) &&
    readFileSync(join(made.dir, '.crew', 'imported', 'from-folder', 'CLAUDE.md'), 'utf8') ===
      'claude rules' &&
    existsSync(join(made.dir, '.crew', 'imported', 'from-folder', '.claude', 'memory', 'MEMORY.md'))
)
check(
  'the original folder is untouched',
  readFileSync(join(notes, 'CLAUDE.md'), 'utf8') === 'claude rules'
)
if (made.git) {
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: made.dir, encoding: 'utf8' })
  check('git does not see the imported notes', status.trim() === '', status)
} else console.log('SKIP  git status (git is not installed)')
const before = existsSync(join(made.dir, '.crew'))
writeMaterial(made.dir, [], made.git)
check('no material writes nothing more', before)
const bare = await makeProjectFolder('Plain', 'No material', parent)
check('skipping leaves no .crew folder', !existsSync(join(bare.dir, '.crew')))

// ---- The CEO's prompt ----
const proj: ProjectState = {
  name: 'Bakery',
  dir: made.dir,
  idea: 'A site',
  git: made.git,
  stage: 'planning',
  plan: null,
  material: { files: read.files.length, skipped: 2 }
}
const withNotes = planningPrompt(proj, 'session', undefined, read.files)
check('prompt carries the pasted text', withNotes.includes('pasted too'))
check(
  'prompt carries the folder files by name',
  withNotes.includes('from-folder/CLAUDE.md') && withNotes.includes('claude rules')
)
check(
  'prompt orders save_background before anything else',
  /Before anything else[^]*save_background/.test(withNotes)
)
check(
  'background step comes before the planning session',
  withNotes.indexOf('save_background') < withNotes.indexOf('Planning session')
)
check(
  'prompt says to skip answered questions and confirm back',
  /skip those questions/.test(withNotes) && /confirm back/.test(withNotes)
)
check('prompt mentions the skipped files', withNotes.includes('2 more file(s)'))
check(
  'prompt works with every setup path',
  (['describe', null] as const).every((p) =>
    planningPrompt(proj, p, undefined, read.files).includes('save_background')
  )
)
const plain: ProjectState = { ...proj, material: undefined }
const base = planningPrompt(plain, null)
check(
  'without material the prompt is as before',
  !/save_background|Background|\.crew/.test(base) &&
    base === planningPrompt(plain, null, undefined, []) &&
    base === planningPrompt(plain, null, undefined, undefined)
)

// ---- The Background opens CLAUDE.md ----
const plan = { summary: 'Make it', notes: 'Use blue.', managers: [] }
await writePlan({ ...proj, plan, background: 'Owner runs a bakery.' })
const md = readFileSync(join(made.dir, 'CLAUDE.md'), 'utf8')
check(
  'CLAUDE.md opens with the Background, then the notes',
  md === '## Background\n\nOwner runs a bakery.\n\nUse blue.\n',
  md
)
await writePlan({ ...proj, plan: { ...plan, notes: '' }, background: 'Only background.' })
check(
  'a Background alone still makes CLAUDE.md',
  readFileSync(join(made.dir, 'CLAUDE.md'), 'utf8') === '## Background\n\nOnly background.\n'
)
await writePlan({ ...plain, dir: bare.dir, plan })
check(
  'without a Background CLAUDE.md is just the notes',
  readFileSync(join(bare.dir, 'CLAUDE.md'), 'utf8') === 'Use blue.\n'
)

// ---- Saved state ----
const back = storedProject(JSON.parse(JSON.stringify({ ...proj, background: 'B' })))
check(
  'material and Background survive a restart',
  back?.background === 'B' &&
    back.material?.files === read.files.length &&
    back.material.skipped === 2
)
check(
  'a project without them reads back without them',
  !('material' in (storedProject(plain) ?? {})) && !('background' in (storedProject(plain) ?? {}))
)

// ---- The CEO has the tool ----
check(
  'board.ts offers save_background',
  /'save_background'/.test(readFileSync('src/main/board.ts', 'utf8'))
)

rmSync(tmp, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
