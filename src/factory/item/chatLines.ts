// A step started with words of yours is kept as "label, blank line, words": the label is the app's, the words are yours.
export const splitStep = (text: string, labels: ReadonlySet<string>): { step: string; said: string } | null => {
  const at = text.indexOf('\n\n')
  if (at < 0) return null
  const step = text.slice(0, at)
  const said = text.slice(at + 2).trim()
  return labels.has(step) && said ? { step, said } : null
}
