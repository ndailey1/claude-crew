// A small, careful zip reader for "Move a chat from Claude": the zip comes from outside the app,
// so it is only ever read into memory (nothing is unpacked to disk by name), bounded in every
// way, and files with unsafe names are left out. Plain zips only (stored or deflated).
import { inflateRawSync } from 'node:zlib'

export const ZIP_LIMITS = {
  zipBytes: 25_000_000, // the zip file itself
  entries: 2000, // entries looked at
  entryBytes: 2_000_000, // one file, once unpacked
  totalBytes: 12_000_000 // all files, once unpacked
}

export interface ZipEntry {
  name: string // forward slashes, no leading slash, no '..'
  data: Buffer
}

// A file name that stays inside the folder it is written to, or null.
export function safeZipName(raw: string): string | null {
  const name = raw.replace(/\\/g, '/')
  if (!name || name.endsWith('/') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return null
  const parts = name.split('/')
  // No control characters: names go into the CEO's prompt and the file system.
  // eslint-disable-next-line no-control-regex
  const control = /[\x00-\x1f\x7f]/
  if (parts.some((p) => p === '' || p === '.' || p === '..' || control.test(p))) return null
  return parts.join('/')
}

// The files of a zip whose names `want` accepts (checked on the safe name before anything is
// unpacked). Files `first` accepts are unpacked first, so they still fit when the total runs out.
// `tooBig` counts wanted files left out because they unpack to more than the limits or can't be
// read (encrypted, damaged).
export function readZip(
  buf: Buffer,
  want: (name: string) => boolean,
  first: (name: string) => boolean = () => false
): { entries: ZipEntry[]; tooBig: number } {
  if (buf.length > ZIP_LIMITS.zipBytes)
    throw new Error('That zip is too big to bring in (over 25 MB). Leave out large files.')
  const bad = (): Error => new Error("That doesn't look like a zip file, or it is damaged.")
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0) throw bad()
  const count = buf.readUInt16LE(eocd + 10)
  let at = buf.readUInt32LE(eocd + 16)
  if (count === 0xffff || at === 0xffffffff)
    throw new Error(
      'That zip is in a format Claude Crew can’t read. Zip fewer files and try again.'
    )
  const records: {
    name: string
    flags: number
    method: number
    csize: number
    usize: number
    local: number
  }[] = []
  const seen = new Set<string>()
  for (let n = 0; n < Math.min(count, ZIP_LIMITS.entries); n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw bad()
    const nlen = buf.readUInt16LE(at + 28)
    const name = safeZipName(buf.toString('utf8', at + 46, at + 46 + nlen))
    const record = {
      name: name ?? '',
      flags: buf.readUInt16LE(at + 8),
      method: buf.readUInt16LE(at + 10),
      csize: buf.readUInt32LE(at + 20),
      usize: buf.readUInt32LE(at + 24),
      local: buf.readUInt32LE(at + 42)
    }
    at += 46 + nlen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
    if (!name || seen.has(name) || !want(name)) continue
    seen.add(name)
    records.push(record)
  }
  records.sort((a, b) => Number(first(b.name)) - Number(first(a.name)))
  const entries: ZipEntry[] = []
  let tooBig = 0
  let total = 0
  let full = false
  for (const { name, flags, method, csize, usize, local } of records) {
    try {
      if (flags & 1 || (method !== 0 && method !== 8) || usize > ZIP_LIMITS.entryBytes)
        throw new Error('unreadable')
      // Once the total would go over, every file after it is left out too.
      if (full || total + usize > ZIP_LIMITS.totalBytes) {
        full = true
        throw new Error('over the total')
      }
      if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('bad')
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      const raw = buf.subarray(start, start + csize)
      if (raw.length !== csize) throw new Error('short')
      // The size the zip claims may be wrong, so the unpacked size is capped as well.
      const cap = Math.min(ZIP_LIMITS.entryBytes, ZIP_LIMITS.totalBytes - total)
      const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, cap) })
      if (data.length > cap) throw new Error('too big')
      total += data.length
      entries.push({ name, data })
    } catch {
      tooBig++
    }
  }
  return { entries, tooBig }
}
