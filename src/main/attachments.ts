import { app, nativeImage } from 'electron'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join, sep } from 'node:path'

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

const MAX_IMAGES = 8
const MAX_SIDE = 1568

// A request with the pictures it names under attachmentsDir() sent as real images, so a teammate
// that cannot read files (the CEO) sees them too. Each is shrunk to MAX_SIDE on its longer side and sent as JPEG.
// With no picture the request stays the plain text it was.
export function imagePrompt(prompt: string): string | AsyncGenerator<SDKUserMessage> {
  const dir = (attachmentsDir() + sep).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const paths = [
    ...new Set(prompt.match(new RegExp(`${dir}[\\w.-]+\\.(png|jpe?g|gif|webp)`, 'gi')))
  ]
  const images = paths.slice(0, MAX_IMAGES).flatMap((path) => {
    const image = nativeImage.createFromPath(path)
    if (image.isEmpty()) return []
    const { width, height } = image.getSize()
    const small =
      Math.max(width, height) > MAX_SIDE
        ? image.resize(width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE })
        : image
    return [
      {
        type: 'image' as const,
        source: {
          type: 'base64' as const,
          media_type: 'image/jpeg' as const,
          data: small.toJPEG(85).toString('base64')
        }
      }
    ]
  })
  if (!images.length) return prompt
  return (async function* () {
    yield {
      type: 'user',
      session_id: '',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'text', text: prompt }, ...images] }
    }
  })()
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
