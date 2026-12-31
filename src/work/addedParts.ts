import { type OpenedSession, sessionPrefix } from './sessions'
import type { Slice } from './work'

// A session of a part is named after it: ancr-1234-s10. A helper has a word there instead: ancr-1234-log-texts.
const PART = /^[a-z]\d{1,3}[a-z]?$/

const titleOf = (branch: string, part: string) => {
  const words = (branch.toLowerCase().split(new RegExp(`(?:^|[-_/])${part}(?:[-_]|$)`))[1] ?? '').replace(/[-_/]+/g, ' ').trim()
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : 'Added in the chat'
}

export const addedPartId = (name: string, ticket: string | null): string | null => {
  const prefix = sessionPrefix(ticket)
  const rest = name.startsWith(prefix) ? name.slice(prefix.length) : ''
  return PART.test(rest) ? rest.toUpperCase() : null
}

// The parts Claude started after the plan was split: the plan does not list them, but the feature is not done without them.
export const addedParts = (planned: readonly Slice[], sessions: readonly Pick<OpenedSession, 'name' | 'branch'>[], ticket: string | null, dropped: readonly string[] = []): Slice[] => {
  const known = new Set([...planned.map((slice) => slice.id.toUpperCase()), ...dropped])
  const found = new Map<string, Slice>()
  for (const session of sessions) {
    const id = addedPartId(session.name, ticket)
    if (id && !known.has(id)) found.set(id, { id, title: titleOf(session.branch, id.toLowerCase()), lane: '', dependsOn: [], tasks: 0, summary: '' })
  }
  return [...found.values()]
}
