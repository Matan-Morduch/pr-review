import type { TranscriptEntry } from '../api'

const LONG_PROMPT = 600

const PROMPT_LABELS: [RegExp, (match: RegExpExecArray) => string][] = [
  [/^I am reviewing PR [\s\S]*?This is review cycle (\d+)\. Split the code/, (match) => `Order request · cycle ${match[1]}`],
  [/^I am reviewing PR [\s\S]*?This is review cycle (\d+)\. New commits landed after you made the review order/, (match) => `Place new lines · cycle ${match[1]}`],
  [/^Repair the review order you just gave me/, () => 'Order repair request'],
  [/^Review cycle (\d+) of PR /, (match) => `Review sent · cycle ${match[1]}`],
  [/^I am reviewing PR [\s\S]*?This continues my review comment (\d+)/, (match) => `Follow-up on comment #${match[1]}`],
  [/^I am reviewing PR [\s\S]*?I am looking at one part of the review section "([^"]+)"/, (match) => `Explain request · ${match[1]}`],
  [/^I am reviewing PR [\s\S]*?List every field or member of the type shown below \("([^"]+)"\)/, (match) => `Fields request · ${match[1]}`],
  [/^I am reviewing PR [\s\S]*?I have a question about `([^`]+)` ([^.]+)\./, (match) => `Question · ${match[1]} ${match[2]}`],
  [/^Follow-up on `([^`]+)` ([^(]+)\(same rules/, (match) => `Follow-up question · ${match[1]} ${match[2].trim()}`],
]

export const labelPrompt = (text: string): string | null => {
  for (const [pattern, label] of PROMPT_LABELS) {
    const match = pattern.exec(text)
    if (match) return label(match)
  }
  return null
}

const lastLineAfter = (text: string, marker: string) => {
  const index = text.lastIndexOf(marker)
  return index === -1 ? null : text.slice(index + marker.length).trim()
}

export const promptGist = (text: string): string | null =>
  lastLineAfter(text, '\nQuestion: ') ?? lastLineAfter(text, '\nMe: ') ?? lastLineAfter(text, 'change nothing): ')

export type ConsoleItem =
  | { type: 'user'; text: string; at: string; label: string | null; gist: string | null; folded: boolean }
  | { type: 'assistant'; text: string; at: string }
  | { type: 'tools'; lines: string[]; at: string }
  | { type: 'note'; text: string; at: string; label: string }

export const toConsoleItems = (entries: readonly TranscriptEntry[]): ConsoleItem[] => {
  const items: ConsoleItem[] = []
  for (const entry of entries) {
    const previous = items[items.length - 1]
    if (entry.role === 'tool') {
      if (previous?.type === 'tools') previous.lines.push(entry.text)
      else items.push({ type: 'tools', lines: [entry.text], at: entry.at })
      continue
    }
    if (entry.role === 'assistant') {
      items.push({ type: 'assistant', text: entry.text, at: entry.at })
      continue
    }
    if (entry.role === 'user') {
      const label = labelPrompt(entry.text)
      items.push({
        type: 'user',
        text: entry.text,
        at: entry.at,
        label,
        gist: label && /^(Question|Follow-up)/.test(label) ? promptGist(entry.text) : null,
        folded: label !== null || entry.text.length > LONG_PROMPT,
      })
      continue
    }
    items.push({
      type: 'note',
      text: entry.text,
      at: entry.at,
      label: entry.role === 'summary' ? 'Earlier conversation was summarized' : 'System note',
    })
  }
  return items
}

export const pendingQuestion = (runKind: string, chat: readonly { role: string; text: string }[], items: readonly ConsoleItem[]): string | null => {
  if (runKind.split(':')[0] !== 'chat') return null
  const asked = [...chat].reverse().find((message) => message.role === 'me')?.text.trim()
  if (!asked) return null
  const lastUser = [...items].reverse().find((item) => item.type === 'user')
  return lastUser?.type === 'user' && lastUser.text.trim() === asked ? null : asked
}
