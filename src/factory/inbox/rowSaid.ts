const SAID: [RegExp, string][] = [
  [/^Seen$/, 'Marked as seen.'],
  [/^(Try|Fix) again\b/, 'Started again.'],
  [/^Investigate$/, 'Investigation started.'],
  [/^Write answers$/, 'Claude writes the answers.'],
  [/^Stop merging$/, 'Out of the merge queue.'],
  [/^Check again$/, 'Read again.'],
]

// The toast after a button on a row: what the server said happened, else what the button does. Never "done" for work that only started.
export const saidAfter = (label: string, answer: unknown): string => {
  const text = typeof answer === 'object' && answer !== null && 'text' in answer ? (answer as { text: unknown }).text : null
  if (typeof text === 'string' && text.trim()) return text
  return SAID.find(([pattern]) => pattern.test(label))?.[1] ?? `${label}: done.`
}
