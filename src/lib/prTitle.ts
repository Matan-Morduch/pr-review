const NOISE = [
  /^(?:feat|fix|refactor|chore|docs|test|tests|perf|build|ci|style|revert)(?:\([^)]*\))?!?:\s*/i,
  /^\[[A-Z][A-Z0-9]*-\d+\]\s*/i,
  /^\(\d+[a-z]?\s*(?:\/|of)\s*\d+\)\s*/i,
  /\s*\[[A-Z][A-Z0-9]*-\d+\]$/i,
  /\s*\(\d+[a-z]?\s*(?:\/|of)\s*\d+\)$/i,
]
// "S3 bucket" is the storage of AWS, not a part.
const SLICE = /^(?!S3 buckets?\b)([SF]\d+[a-z]?)(?:\s*[—–:.-]+\s*|\s+)(?=\S)/

const withoutNoise = (title: string): string => {
  const next = NOISE.reduce((text, noise) => text.replace(noise, ''), title)
  return next === title ? title : withoutNoise(next)
}

/** "S3" in a title is "Part 3" on the screen. "F1" is the first frontend part of the same plan, so it never reads as a second "Part 1". */
export const sliceWord = (slice: string): string => slice.replace(/^S(?=\d)/i, 'Part ').replace(/^F(?=\d)/i, 'Frontend part ')

export interface PrTitleParts {
  slice: string
  text: string
}

// "feat(go): [ANCR-5737] S1 — return an ad-hoc invoice (1 of 7)" is slice S1, "return an ad-hoc invoice": the row already says the ticket and the place in the stack.
export const prTitleParts = (title: string): PrTitleParts => {
  const read = (text: string, slice: string): PrTitleParts => {
    const bare = withoutNoise(text.trim())
    const found = SLICE.exec(bare)
    return found && (slice === '' || found[1] === slice) ? read(bare.slice(found[0].length), found[1]) : { slice, text: bare }
  }
  const parts = read(title, '')
  return parts.text === '' ? { slice: '', text: title.trim() } : parts
}

// The name of a pull request in a list. Show the full title as the tooltip.
export const shortPrTitle = (title: string, { slice = true }: { slice?: boolean } = {}): string => {
  const parts = prTitleParts(title)
  return slice && parts.slice !== '' ? `${sliceWord(parts.slice)} ${parts.text}` : parts.text
}
