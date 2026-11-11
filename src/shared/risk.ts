// How risky a request is, for its colour in Approvals and for batch approval: reading is low;
// changing files in the teammate's own folder or running an ordinary command is medium; anything
// that deletes, publishes, reaches another computer or leaves the folder is high.
export type Risk = 'low' | 'medium' | 'high'

const READS = ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebSearch', 'WebFetch', 'TodoWrite']
const EDITS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']
const RISKY_COMMAND =
  /(^|[\s;&|(])(rm|rmdir|sudo|su|chmod|chown|mv|dd|mkfs|kill|pkill|killall|shutdown|reboot|curl|wget|ssh|scp|rsync|ftp|nc|launchctl|crontab|security|osascript)\b|\bgit\s+(push|reset|clean|rebase|filter-branch|checkout\s+--|branch\s+-D|tag\s+-d)|\b(npm|yarn|pnpm)\s+publish|\bgh\s+(pr\s+merge|release|repo\s+delete)|\|\s*(sh|bash|zsh)\b|>\s*[~/]/
const RISKY_ACTION =
  /send|post|delete|remove|create|update|write|publish|share|invite|pay|transfer/i

const inside = (path: unknown, workdir: string): boolean => {
  if (typeof path !== 'string' || !path) return true
  const p = path.replace(/\/+$/, '')
  const w = workdir.replace(/\/+$/, '')
  return !p.startsWith('/') && !p.startsWith('~')
    ? !p.split('/').includes('..')
    : p === w || p.startsWith(`${w}/`)
}

export function riskOf(toolName: string, input: Record<string, unknown>, workdir: string): Risk {
  if (READS.includes(toolName)) {
    const where = input.file_path ?? input.notebook_path ?? input.path
    return inside(where, workdir) ? 'low' : 'medium'
  }
  if (EDITS.includes(toolName))
    return inside(input.file_path ?? input.notebook_path, workdir) ? 'medium' : 'high'
  if (toolName === 'Bash')
    return typeof input.command === 'string' && !RISKY_COMMAND.test(input.command)
      ? 'medium'
      : 'high'
  // Connector tools (mcp__…): sending, posting or changing something elsewhere is high.
  if (toolName.startsWith('mcp__')) return RISKY_ACTION.test(toolName) ? 'high' : 'medium'
  return 'medium'
}

export const RISK_LABEL: Record<Risk, string> = {
  low: 'Low risk',
  medium: 'Check',
  high: 'High risk'
}
