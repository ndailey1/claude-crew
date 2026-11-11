// Files that look like secrets (keys, .env files, credentials), which Claude Crew never attaches
// or offers in the @ picker. A check of the name and path only: it can't see inside a file.
const SECRET =
  /(^|[/\\])(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key|p12|pfx)|credentials(\.json)?|\.netrc|\.npmrc|\.pypirc)$|[/\\]\.(ssh|aws|gnupg)[/\\]/i

export function attachmentProblem(name: string, path?: string): string | null {
  if (SECRET.test(name) || (path && SECRET.test(path))) return `${name} looks like a secret file`
  return null
}
