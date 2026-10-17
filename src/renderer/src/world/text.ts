// Word-wraps text into Pokémon-style pages: two lines for the map's text box, more for the tour's.
export function paginate(text: string, perLine: number, linesPerPage = 2): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let current = ''
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > perLine) {
        if (current) lines.push(current)
        lines.push(word.slice(0, perLine))
        word = word.slice(perLine)
        current = ''
      }
      if (!current) current = word
      else if (current.length + 1 + word.length <= perLine) current += ` ${word}`
      else {
        lines.push(current)
        current = word
      }
    }
    if (current) lines.push(current)
  }
  const pages: string[] = []
  for (let i = 0; i < lines.length; i += linesPerPage)
    pages.push(lines.slice(i, i + linesPerPage).join('\n'))
  return pages.length ? pages : ['']
}
