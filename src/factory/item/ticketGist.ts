const MOST = 300
const NOTES = /^(\+\+\+|>>>)/
const HEADING = /^#{1,6}\s/

const cut = (text: string) => {
  if (text.length <= MOST) return text
  const sentences = text.slice(0, MOST).match(/^.*[.!?](?=\s|$)/s)?.[0]
  return sentences ?? `${text.slice(0, MOST - 1).trimEnd()}…`
}

// The ticket's first paragraph, so the page says what the bug is without the whole ticket.
export const ticketGist = (markdown: string): { text: string; more: boolean } => {
  const blocks = markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
  const first = blocks.findIndex((block) => !HEADING.test(block))
  if (first === -1) return { text: '', more: false }
  const block = blocks[first]
  if (NOTES.test(block)) return { text: '', more: true }
  const text = cut(block.replace(/\s*\n\s*/g, ' '))
  return { text, more: text !== block.replace(/\s*\n\s*/g, ' ') || first < blocks.length - 1 }
}
