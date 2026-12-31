const MAX_SHOWN = 1200

// A long answer shows its start, cut between two paragraphs, so its Markdown stays whole.
export const foldedText = (text: string): { shown: string; isFolded: boolean } => {
  if (text.length <= MAX_SHOWN * 1.25) return { shown: text, isFolded: false }
  const parts = text.split('\n\n')
  let shown = parts[0]
  for (const part of parts.slice(1)) {
    if (shown.length + part.length > MAX_SHOWN) break
    shown += `\n\n${part}`
  }
  const fences = (shown.match(/^```/gm) ?? []).length
  return { shown: fences % 2 === 1 ? `${shown}\n\`\`\`` : shown, isFolded: true }
}
