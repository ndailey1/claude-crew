import type { PermissionRequest } from '../../../shared/types'

export interface Question {
  question: string
  header: string
  options: { label: string; description: string }[]
  multiSelect: boolean
}

// The questions inside an AskUserQuestion request, tolerant of odd input.
export function questionsOf(request: PermissionRequest): Question[] {
  const raw = Array.isArray(request.input.questions) ? (request.input.questions as unknown[]) : []
  return raw.flatMap((q): Question[] => {
    if (!q || typeof q !== 'object') return []
    const o = q as Record<string, unknown>
    const options = Array.isArray(o.options)
      ? (o.options as Record<string, unknown>[])
          .filter((x) => x && typeof x.label === 'string')
          .map((x) => ({
            label: String(x.label),
            description: typeof x.description === 'string' ? x.description : ''
          }))
      : []
    if (typeof o.question !== 'string' || !options.length) return []
    return [
      {
        question: o.question,
        header: typeof o.header === 'string' ? o.header : '',
        options,
        multiSelect: !!o.multiSelect
      }
    ]
  })
}
