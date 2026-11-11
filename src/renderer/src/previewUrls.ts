// Web addresses on this computer (a dev server: localhost, 127.0.0.1, 0.0.0.0, ::1) found in
// some text, each once, the address a server listens on everywhere shown as localhost.
const LOCAL =
  /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s'"`<>)\]]*)?/gi

export function localUrls(text: string): string[] {
  // Terminal colours would split an address.
  const plain = text.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
  const found = (plain.match(LOCAL) ?? []).map((u) =>
    u.replace(/\/\/(0\.0\.0\.0|\[::\])/, '//localhost').replace(/[.,;:]+$/, '')
  )
  return [...new Set(found)].slice(0, 3)
}
