// Plain-language description of a standing approval rule, shared by the app and its UI.
export function describeRule(r: { tool: string; match: string }): string {
  if (r.tool === 'Bash') return r.match ? `commands starting with "${r.match}"` : 'any command'
  if (r.tool === 'Edit')
    return r.match ? `file edits in ${r.match}` : 'any file edit in their folder'
  if (r.tool === 'WebFetch') return r.match ? `fetches from ${r.match}` : 'any web fetch'
  return r.match ? `${r.tool} starting with "${r.match}"` : `any ${r.tool} use`
}
