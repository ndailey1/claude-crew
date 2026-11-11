import { app } from 'electron'
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'

// Files the Owner pasted into a request (a screenshot, say) that exist nowhere on disk yet.
// Agents may read this folder without asking (see additionalDirectories in agent.ts).
// Ones older than KEEP_DAYS are deleted when the app starts (see pruneAttachments).
export const attachmentsDir = (): string => join(app.getPath('userData'), 'attachments')

const MAX_BYTES = 25 * 1024 * 1024

export async function saveAttachment(name: unknown, data: unknown): Promise<string> {
  if (!(data instanceof Uint8Array)) throw new Error('Not a file')
  if (data.byteLength > MAX_BYTES) throw new Error('That file is too big to attach (25 MB at most)')
  const safe =
    basename(String(name ?? ''))
      .replace(/[^\w.-]/g, '_')
      .slice(-80) || 'file'
  await mkdir(attachmentsDir(), { recursive: true })
  const file = join(attachmentsDir(), `${randomUUID().slice(0, 8)}-${safe}`)
  await writeFile(file, data)
  return file
}

const KEEP_DAYS = 30

// Deletes pasted files older than KEEP_DAYS. Run once at start; a missing folder is fine.
export async function pruneAttachments(now = Date.now()): Promise<number> {
  const names = await readdir(attachmentsDir()).catch(() => [] as string[])
  let removed = 0
  for (const name of names) {
    const file = join(attachmentsDir(), name)
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && now - info.mtimeMs > KEEP_DAYS * 86_400_000) {
      await unlink(file).catch(() => undefined)
      removed++
    }
  }
  return removed
}
