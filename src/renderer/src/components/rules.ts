import type { ApprovalRule } from '../../../shared/types'

// The kinds of rule a newcomer needs, in plain words. Any other tool is a rule of its own
// under Profile → Advanced.
export const RULE_KINDS: { tool: string; label: string; placeholder: string }[] = [
  { tool: 'Bash', label: 'Commands', placeholder: 'Commands that start with…, e.g. npm test' },
  {
    tool: 'Edit',
    label: 'File changes',
    placeholder: 'Files under…, e.g. src/ (empty = any file in their folder)'
  },
  { tool: 'WebFetch', label: 'Websites', placeholder: 'Websites at…, e.g. docs.python.org' },
  { tool: 'WebSearch', label: 'Web searches', placeholder: 'Leave empty to allow any search' }
]

// "commands", "file changes", or the tool's own name.
export const ruleKind = (tool: string): string =>
  RULE_KINDS.find((k) => k.tool === tool)?.label.toLowerCase() ?? tool

export const ruleSummary = (rules: ApprovalRule[]): string =>
  [...new Set(rules.map((r) => ruleKind(r.tool)))].join(', ')
