import type { LogEntry } from './types'

// A conversation as Markdown, for Export: requests, replies and what was done, with times.
// Tool output is left out (it is long and often noisy); what each tool was used for stays.
export function transcriptMarkdown(name: string, log: LogEntry[], now = new Date()): string {
  const time = (ts: number): string =>
    new Date(ts).toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  const out = [
    `# ${name}: conversation`,
    '',
    `Exported ${time(now.getTime())} from Claude Crew.`,
    ''
  ]
  for (const e of log) {
    if (e.kind === 'task') out.push(`## ${e.from ?? 'You'} · ${time(e.ts)}`, '', e.text, '')
    else if (e.kind === 'text') out.push(`**${name}:** ${e.text}`, '')
    else if (e.kind === 'tool_use') out.push(`- ${e.name}${e.summary ? `: \`${e.summary}\`` : ''}`)
    else if (e.kind === 'permission')
      out.push(
        `- ${e.decision === 'deny' ? 'Denied' : 'Allowed'} ${e.toolName}${e.by ? ` (${e.by})` : ''}`
      )
    else if (e.kind === 'result')
      out.push(
        '',
        `**${e.result.ok ? 'Done' : 'Failed'}** after ${Math.round(e.result.durationMs / 1000)}s` +
          (e.result.usage ? ` · ≈ $${e.result.usage.costUsd.toFixed(2)} of work` : ''),
        '',
        e.result.text,
        ''
      )
    else if (e.kind === 'error') out.push(`> Error: ${e.text}`, '')
    else if (e.kind === 'board') out.push(`> ${e.text}`, '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}
