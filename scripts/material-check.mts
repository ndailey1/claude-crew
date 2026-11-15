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
  WORK_LIMITS,
  commitWorkFiles,
  makeProjectFolder,
  pickedHandoffZips,
  pickedMaterialFolders,
  planningPrompt,
  readMaterial,
  storedProject,
  writeMaterial,
  writePlan
} from '../src/main/project'
import { ZIP_LIMITS, readZip, safeZipName } from '../src/main/zip'
import { HANDOFF_PROMPT } from '../src/shared/handoff'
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
  'prompt says to skip answered questions and open with a three-line confirmation',
  /skip those questions/.test(withNotes) &&
    /open with "Here is what I understood:" and three short lines/.test(withNotes)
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

// ---- Move a chat from Claude ----
// A zip is made with the system zip tool (what Claude's download looks like), and by hand for the
// names a careful reader must refuse.
const chat = join(tmp, 'chat')
put(join(chat, 'HANDOFF.md'), '# Goal\nA bakery site for Rosa.\n# Next steps\nPick the colours.')
put(join(chat, 'site', 'index.html'), '<html></html>')
put(join(chat, 'site', 'menu.md'), 'Rolls, loaves')
put(join(chat, 'notes.txt'), 'extra notes')
put(join(chat, '.hidden', 'x.md'), 'hidden')
put(join(chat, 'node_modules', 'x.md'), 'junk')
const zipPath = join(tmp, 'chat.zip')
execFileSync('zip', ['-qr', zipPath, '.'], { cwd: chat })
check(
  'a zip that was not chosen with the picker is refused',
  /Choose the zip again/.test(throws(() => readMaterial({ handoffZip: zipPath })))
)
pickedHandoffZips.add(zipPath)
check(
  'a relative zip path is refused',
  /Choose the zip again/.test(throws(() => readMaterial({ handoffZip: 'chat.zip' })))
)
const fromZip = readMaterial({ handoffZip: zipPath })
check(
  'zip: HANDOFF.md first, then notes, then the code files; hidden and build files left out',
  fromZip.files.map((f) => f.name).join() ===
    [
      'from-chat/HANDOFF.md',
      'from-chat/notes.txt',
      'from-chat/site/menu.md',
      'site/index.html'
    ].join(),
  fromZip.files.map((f) => f.name).join()
)
check(
  'zip: text is read, nothing skipped',
  fromZip.files[0].text.includes('Pick the colours') && fromZip.skipped === 0
)
const both = readMaterial({ handoffZip: zipPath, handoffText: 'pasted handoff', text: 'notes' })
check(
  'a pasted handoff is HANDOFF.md and comes first',
  both.files[0].name === 'HANDOFF.md' &&
    both.files[0].text === 'pasted handoff' &&
    both.files[1].name === 'from-chat/HANDOFF.md'
)
check(
  'a pasted handoff alone works',
  readMaterial({ handoffText: '  # Goal\nX  ' }).files[0].text === '# Goal\nX'
)
check('a blank pasted handoff is nothing', readMaterial({ handoffText: ' \n' }).files.length === 0)

const emptyZip = join(tmp, 'empty.zip')
execFileSync('zip', ['-q', emptyZip, 'photo.png'], {
  cwd: (put(join(tmp, 'ez', 'photo.png'), 'x'), join(tmp, 'ez'))
})
pickedHandoffZips.add(emptyZip)
check(
  'a zip with nothing readable says so in plain words',
  /no notes or files Claude Crew can bring in/.test(
    throws(() => readMaterial({ handoffZip: emptyZip }))
  )
)
const notZip = join(tmp, 'fake.zip')
writeFileSync(notZip, 'this is not a zip at all, just words')
pickedHandoffZips.add(notZip)
check(
  'a file that is not a zip says so',
  /doesn't look like a zip/.test(throws(() => readMaterial({ handoffZip: notZip })))
)
const goneZip = join(tmp, 'gone.zip')
pickedHandoffZips.add(goneZip)
check(
  'a zip that vanished says so',
  /is gone/.test(throws(() => readMaterial({ handoffZip: goneZip })))
)

// Unsafe names, duplicate names, encrypted files and a zip bomb, made by hand with python.
const evilZip = join(tmp, 'evil.zip')
execFileSync('python3', [
  '-I',
  '-c',
  `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
z.writestr('HANDOFF.md', 'safe handoff')
z.writestr('../escape.md', 'escaped')
z.writestr('a/../../escape2.md', 'escaped too')
z.writestr('/abs.md', 'absolute')
z.writestr('C:/win.md', 'drive')
z.writestr('..\\\\back.md', 'backslash')
z.writestr('__MACOSX/._HANDOFF.md', 'mac junk')
z.writestr('bomb.md', 'A' * 50_000_000)
z.writestr('ok/deep.md', 'deep')
z.writestr('bell\\x07.md', 'control character')
z.writestr('two\\nlines.md', 'newline')
z.close()
`,
  evilZip
])
pickedHandoffZips.add(evilZip)
const evil = readMaterial({ handoffZip: evilZip })
check(
  'zip: unsafe names are left out; only safe files remain',
  evil.files.map((f) => f.name).join() === 'from-chat/HANDOFF.md,from-chat/ok/deep.md',
  evil.files.map((f) => f.name).join()
)
check(
  'zip: a file that unpacks past the limit is skipped and counted',
  evil.skipped === 1,
  `${evil.skipped}`
)
check(
  'zip: the code file is a working file, kept with its folder',
  fromZip.files
    .filter((f) => f.work)
    .map((f) => f.name)
    .join() === 'site/index.html'
)
check(
  'a name with a control character is refused',
  safeZipName('a\x07.md') === null &&
    safeZipName('a\nb.md') === null &&
    safeZipName('a\x7f.md') === null &&
    safeZipName('ok/fine name.md') === 'ok/fine name.md'
)

// The total unpacked size is capped too, and HANDOFF.md is unpacked first so it always fits.
const totalZip = join(tmp, 'total.zip')
execFileSync('python3', [
  '-I',
  '-c',
  `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
for i in range(10):
    z.writestr('big%d.txt' % i, 'a' * 1_900_000)
z.writestr('HANDOFF.md', 'last handoff')
z.close()
`,
  totalZip
])
const totalBuf = readFileSync(totalZip)
const inTotal = readZip(
  totalBuf,
  () => true,
  (n) => /(^|\/)HANDOFF\.md$/i.test(n)
)
const totalBytes = inTotal.entries.reduce((n, e) => n + e.data.length, 0)
check(
  'zip: all files together unpack to no more than the total; the rest are counted',
  totalBytes <= ZIP_LIMITS.totalBytes && inTotal.entries.length === 7 && inTotal.tooBig === 4,
  `${inTotal.entries.length} entries, ${totalBytes} bytes, ${inTotal.tooBig} too big`
)
check(
  'zip: HANDOFF.md is kept even when it is last and the total runs out',
  inTotal.entries[0]?.name === 'HANDOFF.md' &&
    !readZip(totalBuf, () => true).entries.some((e) => e.name === 'HANDOFF.md')
)
pickedHandoffZips.add(totalZip)
const totalRead = readMaterial({ handoffZip: totalZip })
check(
  'zip: the read keeps HANDOFF.md first and counts what the total left out',
  totalRead.files[0]?.name === 'from-chat/HANDOFF.md' &&
    totalRead.files[0].text === 'last handoff' &&
    totalRead.skipped >= 4,
  `${totalRead.files.map((f) => f.name).join()} ${totalRead.skipped}`
)

// A working file goes into the project as is, so no part of its name may be hidden; notes keep
// their rules (.claude is read, other hidden folders are not).
const dotDir = join(tmp, 'dots')
put(join(dotDir, 'HANDOFF.md'), 'handoff')
put(join(dotDir, '.mcp.json'), '{"mcpServers":{}}')
put(join(dotDir, '.env.json'), '{"KEY":"x"}')
put(join(dotDir, '.eslintrc.json'), '{}')
put(join(dotDir, 'src', '.config.js'), 'x')
put(join(dotDir, '.claude', 'notes.md'), 'claude notes')
put(join(dotDir, '.claude', 'x.json'), '{}')
put(join(dotDir, '.hidden', 'n.md'), 'hidden note')
put(join(dotDir, 'app.js'), 'ok')
const dotZip = join(tmp, 'dots.zip')
execFileSync('zip', ['-qr', dotZip, '.'], { cwd: dotDir })
pickedHandoffZips.add(dotZip)
const dots = readMaterial({ handoffZip: dotZip })
check(
  'zip: .mcp.json, .env.json and other hidden names are not working files',
  dots.files
    .filter((f) => f.work)
    .map((f) => f.name)
    .join() === 'app.js',
  dots.files.map((f) => f.name).join()
)
check(
  'zip: note rules are unchanged (.claude notes read, other hidden folders not)',
  dots.files
    .filter((f) => !f.work)
    .map((f) => f.name)
    .join() === 'from-chat/HANDOFF.md,from-chat/.claude/notes.md',
  dots.files.map((f) => f.name).join()
)

const evilDir = (await makeProjectFolder('Evil', 'x', parent)).dir
writeMaterial(evilDir, evil.files, false)
check(
  'nothing was written outside .crew/imported',
  !existsSync(join(evilDir, 'escape.md')) &&
    !existsSync(join(evilDir, '..', 'escape.md')) &&
    !existsSync(join(evilDir, '.crew', 'escape.md'))
)
const trick = join(tmp, 'trick')
writeMaterial(trick, [{ name: '../../outside.md', text: 'x' }], false)
check('writeMaterial refuses a name that climbs out', !existsSync(join(tmp, 'outside.md')))

// Caps are the same as for a folder, and shared with it.
const manyZip = join(tmp, 'many.zip')
const many = join(tmp, 'many')
put(join(many, 'HANDOFF.md'), 'handoff')
for (let i = 0; i < MATERIAL_LIMITS.files + 4; i++)
  put(join(many, `n${String(i).padStart(3, '0')}.md`), 'note')
execFileSync('zip', ['-qr', manyZip, '.'], { cwd: many })
pickedHandoffZips.add(manyZip)
const manyRead = readMaterial({ handoffZip: manyZip })
check(
  'zip: no more files than the limit; the rest are counted as skipped',
  manyRead.files.length === MATERIAL_LIMITS.files &&
    manyRead.skipped === 5 &&
    manyRead.files[0].name === 'from-chat/HANDOFF.md',
  `${manyRead.files.length} files, ${manyRead.skipped} skipped`
)
const shared = readMaterial({ handoffZip: manyZip, folder: notes })
check(
  'zip and folder share one budget: the folder gets what the zip left (nothing)',
  shared.files.length === MATERIAL_LIMITS.files && shared.skipped === 5 + 6, // the 6 note files of the folder, not even opened
  `${shared.files.length} files, ${shared.skipped} skipped`
)
const longZip = join(tmp, 'long.zip')
const longDir = join(tmp, 'long')
put(join(longDir, 'HANDOFF.md'), 'x'.repeat(MATERIAL_LIMITS.fileChars + 900))
execFileSync('zip', ['-qr', longZip, '.'], { cwd: longDir })
pickedHandoffZips.add(longZip)
check(
  'zip: a long file is cut at the per-file limit, and says so',
  readMaterial({ handoffZip: longZip }).files[0].text ===
    'x'.repeat(MATERIAL_LIMITS.fileChars) + '\n\n[The rest of this file was too long to bring in.]'
)

// ---- Code files from the zip become working files ----
const codeDir = join(tmp, 'code')
put(join(codeDir, 'HANDOFF.md'), '# Goal\nA site.')
put(join(codeDir, 'index.html'), '<h1>hi</h1>')
put(join(codeDir, 'css', 'style.css'), 'h1{color:red}')
put(join(codeDir, 'app.py'), 'print("hi")')
put(join(codeDir, 'data.csv'), 'a,b\n1,2')
put(join(codeDir, 'logo.svg'), '<svg></svg>')
put(join(codeDir, 'ci.yml'), 'on: push')
put(join(codeDir, 'run.sh'), 'echo hi')
put(join(codeDir, 'README.md'), '# From the chat')
put(join(codeDir, 'package-lock.json'), '{}')
put(join(codeDir, '.env'), 'SECRET=1')
put(join(codeDir, '.hidden', 'x.js'), 'x')
put(join(codeDir, 'node_modules', 'x.js'), 'junk')
put(join(codeDir, '.claude', 'settings.json'), '{}')
put(join(codeDir, 'blob.js'), 'a\0b')
writeFileSync(join(codeDir, 'photo.png'), Buffer.from([0x89, 0x50, 0, 1]))
put(join(codeDir, 'big.js'), 'x'.repeat(WORK_LIMITS.fileChars + 1))
const codeZip = join(tmp, 'code.zip')
execFileSync('zip', ['-qr', codeZip, '.'], { cwd: codeDir })
pickedHandoffZips.add(codeZip)
const code = readMaterial({ handoffZip: codeZip })
const workNames = code.files
  .filter((f) => f.work)
  .map((f) => f.name)
  .sort()
check(
  'code, text and data files are working files; lockfiles, .env, hidden, build and binary files are not',
  workNames.join() ===
    'app.py,css/style.css,data.csv,ci.yml,index.html,logo.svg,run.sh'.split(',').sort().join(),
  workNames.join()
)
check(
  'a code file over its cap is left out and counted, never cut; a file with NUL bytes is not counted',
  code.skipped === 1 && !code.files.some((f) => f.name === 'big.js'),
  `${code.skipped}`
)
check(
  'notes still come first (HANDOFF.md, README.md as a note)',
  code.files[0].name === 'from-chat/HANDOFF.md' && code.files.filter((f) => !f.work).length === 2
)
const codeProj = await makeProjectFolder('Coded', 'idea', parent)
writeFileSync(join(codeProj.dir, 'index.html'), 'MINE')
const written = writeMaterial(codeProj.dir, code.files, codeProj.git)
check(
  'working files are written into the project folder, folders kept',
  readFileSync(join(codeProj.dir, 'css', 'style.css'), 'utf8') === 'h1{color:red}' &&
    readFileSync(join(codeProj.dir, 'app.py'), 'utf8') === 'print("hi")'
)
check(
  'a working file never replaces one already there: it goes under from-chat/',
  readFileSync(join(codeProj.dir, 'index.html'), 'utf8') === 'MINE' &&
    readFileSync(join(codeProj.dir, 'from-chat', 'index.html'), 'utf8') === '<h1>hi</h1>' &&
    written.some((f) => f.work && f.name === 'from-chat/index.html')
)
check(
  'notes still go under .crew/imported, not the project root',
  existsSync(join(codeProj.dir, '.crew', 'imported', 'from-chat', 'README.md')) &&
    readFileSync(join(codeProj.dir, 'README.md'), 'utf8').startsWith('# Coded')
)
await commitWorkFiles(codeProj.dir, written)
const tracked = execFileSync('git', ['ls-files'], { cwd: codeProj.dir, encoding: 'utf8' })
check(
  'working files are committed (so managers get them); .crew is not',
  codeProj.git
    ? tracked.includes('css/style.css') &&
        tracked.includes('from-chat/index.html') &&
        !tracked.includes('.crew')
    : true,
  tracked
)
// A file and a folder with the same name (a.js and a.js/b.js) must not fail the project: the
// entry that clashes is left out and the rest are written, whichever comes first.
for (const [label, order] of [
  ['file first', ['a.js', 'a.js/b.js', 'ok.js']],
  ['folder first', ['a.js/b.js', 'a.js', 'ok.js']]
] as const) {
  const clash = join(tmp, `clash-${label.replace(' ', '-')}`)
  mkdirSync(clash, { recursive: true })
  let out: ReturnType<typeof writeMaterial> = []
  const err = throws(() => {
    out = writeMaterial(
      clash,
      order.map((name) => ({ name, text: `// ${name}`, work: true })),
      false
    )
  })
  check(`a file and a folder of the same name: no error (${label})`, err === '', err)
  check(
    // File first, the folder's file clashes and is skipped; folder first, a.js already has a
    // folder in its place, so it goes under from-chat/ like any file that is already there.
    `the clash is skipped or moved aside, the others are written (${label})`,
    out.some((f) => f.name === 'ok.js') &&
      existsSync(join(clash, 'ok.js')) &&
      (label === 'file first' ? out.length === 2 : out.some((f) => f.name === 'from-chat/a.js')),
    JSON.stringify(out.map((f) => f.name))
  )
}

const climb = join(tmp, 'climb')
mkdirSync(climb, { recursive: true })
const keep = writeMaterial(climb, [{ name: '../../outside.py', text: 'x', work: true }], false)
check(
  'writeMaterial refuses a working file that climbs out',
  !existsSync(join(tmp, 'outside.py')) &&
    !existsSync(join(climb, '..', '..', 'outside.py')) &&
    keep.length === 0
)
const manyCode = join(tmp, 'manycode')
for (let i = 0; i < WORK_LIMITS.files + 3; i++) put(join(manyCode, `f${i}.js`), 'x')
const manyCodeZip = join(tmp, 'manycode.zip')
execFileSync('zip', ['-qr', manyCodeZip, '.'], { cwd: manyCode })
pickedHandoffZips.add(manyCodeZip)
const manyCodeRead = readMaterial({ handoffZip: manyCodeZip })
check(
  'working files have their own file cap; the rest are counted',
  manyCodeRead.files.length === WORK_LIMITS.files && manyCodeRead.skipped === 3,
  `${manyCodeRead.files.length}, ${manyCodeRead.skipped}`
)
const noNotes = readMaterial({ handoffZip: manyCodeZip })
check(
  'notes budget is untouched by code files',
  noNotes.files.every((f) => f.work)
)
const codeBg = planningPrompt(
  { ...proj, material: { files: 2, skipped: 0, work: written.filter((f) => f.work).length } },
  'session',
  undefined,
  written
)
check(
  'the CEO is told which working files arrived, by name, and that they are committed',
  /already in the project folder and committed/.test(codeBg) &&
    codeBg.includes('css/style.css') &&
    codeBg.includes('from-chat/index.html') &&
    !codeBg.includes('<file name="css/style.css">') &&
    !codeBg.includes('h1{color:red}')
)
check(
  'the saved project keeps the working-file count',
  storedProject({ ...proj, material: { files: 2, skipped: 0, work: 7 } })?.material?.work === 7
)

// A commit that fails is reported, not swallowed: commitWorkFiles gives the reason in plain words
// and the CEO's prompt says the files are not committed instead of claiming they are.
if (codeProj.git) {
  const fine = await makeProjectFolder('Fine', 'idea', parent)
  const fw = writeMaterial(fine.dir, [{ name: 'app.js', text: '1', work: true }], true)
  check('a successful commit reports nothing wrong', (await commitWorkFiles(fine.dir, fw)) === null)
}
if (codeProj.git) {
  const hooked = await makeProjectFolder('Hooked', 'idea', parent)
  const hook = join(hooked.dir, '.git', 'hooks', 'pre-commit')
  writeFileSync(hook, '#!/bin/sh\necho "hook says no" >&2\nexit 1\n', { mode: 0o755 })
  const hw = writeMaterial(hooked.dir, [{ name: 'app.js', text: '1', work: true }], true)
  const why = await commitWorkFiles(hooked.dir, hw)
  check(
    'a failed commit returns why, in plain words',
    typeof why === 'string' && /^git could not save them \(.*hook says no/.test(why),
    String(why)
  )
  const failedBg = planningPrompt(
    { ...proj, material: { files: 0, skipped: 0, work: 1, uncommitted: why ?? '' } },
    'session',
    undefined,
    hw
  )
  check(
    'the CEO is told the files are NOT committed, with the reason, and to tell the Owner',
    /could NOT be committed: git could not save them/.test(failedBg) &&
      !/already in the project folder and committed/.test(failedBg) &&
      /Say so plainly to the Owner/.test(failedBg)
  )
  check(
    'the saved project keeps the reason',
    storedProject({ ...proj, material: { files: 0, skipped: 0, work: 1, uncommitted: 'x' } })
      ?.material?.uncommitted === 'x'
  )
}
const crewSrc = readFileSync('src/main/crew.ts', 'utf8')
check(
  'New project tells the Owner in the CEO chat when the commit failed',
  /if \(uncommitted\)[^]*\.notice\(/.test(crewSrc)
)

// The CEO reads HANDOFF.md first, and is told what it is.
const handoffProj: ProjectState = { ...proj, material: { files: both.files.length, skipped: 0 } }
const hp = planningPrompt(handoffProj, 'session', undefined, both.files)
check(
  'prompt names HANDOFF.md and says to read it first',
  /HANDOFF\.md is a handoff[^]*read it first/.test(hp) &&
    hp.indexOf('<file name="HANDOFF.md">') < hp.indexOf('<file name="from-chat/HANDOFF.md">') &&
    hp.indexOf('<file name="HANDOFF.md">') < hp.indexOf('pasted-notes.md')
)
check(
  'without a handoff the prompt does not mention one',
  !/HANDOFF\.md is a handoff/.test(planningPrompt(proj, 'session', undefined, read.files))
)
const bothDir = (await makeProjectFolder('Moved', 'x', parent)).dir
writeMaterial(bothDir, both.files, false)
check(
  'handoff files are copied under .crew/imported',
  readFileSync(join(bothDir, '.crew', 'imported', 'HANDOFF.md'), 'utf8') === 'pasted handoff' &&
    existsSync(join(bothDir, '.crew', 'imported', 'from-chat', 'site', 'menu.md'))
)

// The prompt the Owner copies into Claude.
const asks = ['Goal', 'Decisions so far', 'Current state', 'Open questions', 'Next steps', 'Files']
check(
  'handoff prompt asks for HANDOFF.md with every section',
  HANDOFF_PROMPT.includes('HANDOFF.md') && asks.every((h) => HANDOFF_PROMPT.includes(`# ${h}`))
)
check(
  'handoff prompt asks for a zip of HANDOFF.md and the files',
  /zip file/.test(HANDOFF_PROMPT) && /files you made/.test(HANDOFF_PROMPT)
)
check(
  'handoff prompt has a fallback: print one copyable block when files cannot be made',
  /can't create files[^]*one block of text/.test(HANDOFF_PROMPT)
)

// The dialog and the handlers are wired up.
const dialog = readFileSync('src/renderer/src/components/NewProjectDialog.tsx', 'utf8')
check(
  'dialog has Move a chat from Claude, Copy handoff prompt, the zip picker and the skipped notice',
  dialog.includes('Move a chat from Claude') &&
    dialog.includes('Copy handoff prompt') &&
    dialog.includes('pickHandoffZip') &&
    dialog.includes('bring-in-skipped')
)
const index = readFileSync('src/main/index.ts', 'utf8')
check(
  'main registers the zip picker and the preview',
  index.includes("'project:pickHandoffZip'") && index.includes("'project:previewMaterial'")
)

rmSync(tmp, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
