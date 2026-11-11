// Files that look like secrets (keys, .env files, credentials, cloud and CLI logins), which
// Claude Crew never attaches or offers in the @ picker: by the name, by the folder it lives in,
// and, where the contents are at hand, by what is in it.
const SECRET_NAME =
  /(^|[/\\])(\.env(\..*)?|[^/\\]*\.env|\.envrc|id_(rsa|dsa|ecdsa|ed25519)(_sk)?|[^/\\]*\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)|credentials(\.json)?|\.git-credentials|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|secrets?(\.[\w-]+)?\.(ya?ml|json|toml|ini|txt)|service[-_]?account[^/\\]*\.json|client_secrets?[^/\\]*\.json)$/i
const SECRET_FOLDER =
  /[/\\](\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.azure|\.config[/\\](gh|gcloud))[/\\]/i
// What a key or token looks like inside a file: private keys and the common API key formats.
const SECRET_TEXT =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bsk-ant-[\w-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{20,}|\bxox[abprs]-[\w-]{10,}|\bsk_live_\w{20,}|"private_key"\s*:\s*"-----BEGIN/

export function attachmentProblem(name: string, path?: string): string | null {
  if (SECRET_NAME.test(name) || (path && (SECRET_NAME.test(path) || SECRET_FOLDER.test(path))))
    return `${name} looks like a secret file`
  return null
}

// The same check on a file's contents (its first part is enough for a key or token).
export function secretContentProblem(name: string, text: string): string | null {
  return SECRET_TEXT.test(text) ? `${name} looks like it holds a key or token` : null
}
