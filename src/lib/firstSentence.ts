const LONGEST = 200
const SHORT_FOR = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|no)\.$/i

const plain = (line: string) =>
  line
    .replace(/^\s*(?:#{1,6}|[-*>]|\d+\.)\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, (_, bold?: string, code?: string) => bold ?? code ?? '')
    .trim()

// What a run wrote, as one line of a list. The whole text is one click away.
export const firstSentence = (text: string): string => {
  const line = plain(text.split('\n').find((candidate) => candidate.trim() !== '') ?? '')
  const end = [...line.matchAll(/[.!?](?=\s+[^\s·])/g)].map((found) => found.index + 1).find((at) => !SHORT_FOR.test(line.slice(0, at)))
  const sentence = end === undefined ? line : line.slice(0, end)
  return sentence.length <= LONGEST ? sentence : `${sentence.slice(0, LONGEST).replace(/\s+\S*$/, '')}…`
}
