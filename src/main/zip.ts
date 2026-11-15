// A small, careful zip reader for "Move a chat from Claude": the zip comes from outside the app,
// so it is only ever read into memory (nothing is unpacked to disk by name), bounded in every
// way, and files with unsafe names are left out. Plain zips only (stored or deflated).
import { inflateRawSync } from 'node:zlib'

export const ZIP_LIMITS = {
  zipBytes: 25_000_000, // the zip file itself
  entries: 2000, // entries looked at
  entryBytes: 2_000_000 // one file, once unpacked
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
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\0'))) return null
  return parts.join('/')
}

// The files of a zip whose names `want` accepts (checked on the safe name before anything is
// unpacked). `tooBig` counts wanted files left out because they unpack to more than the limit or
// can't be read (encrypted, damaged).
export function readZip(
  buf: Buffer,
  want: (name: string) => boolean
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
  const entries: ZipEntry[] = []
  const seen = new Set<string>()
  let tooBig = 0
  for (let n = 0; n < Math.min(count, ZIP_LIMITS.entries); n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw bad()
    const flags = buf.readUInt16LE(at + 8)
    const method = buf.readUInt16LE(at + 10)
    const csize = buf.readUInt32LE(at + 20)
    const usize = buf.readUInt32LE(at + 24)
    const nlen = buf.readUInt16LE(at + 28)
    const elen = buf.readUInt16LE(at + 30)
    const clen = buf.readUInt16LE(at + 32)
    const local = buf.readUInt32LE(at + 42)
    const name = safeZipName(buf.toString('utf8', at + 46, at + 46 + nlen))
    at += 46 + nlen + elen + clen
    if (!name || seen.has(name) || !want(name)) continue
    seen.add(name)
    try {
      if (flags & 1 || (method !== 0 && method !== 8) || usize > ZIP_LIMITS.entryBytes)
        throw new Error('unreadable')
      if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('bad')
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      const raw = buf.subarray(start, start + csize)
      if (raw.length !== csize) throw new Error('short')
      const data =
        method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: ZIP_LIMITS.entryBytes })
      entries.push({ name, data })
    } catch {
      tooBig++
    }
  }
  return { entries, tooBig }
}
