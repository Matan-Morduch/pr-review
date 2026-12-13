import type { WorkKind } from '../../work/work'

export const NEW_KINDS = ['feature', 'bug', 'task', 'idea'] as const
export type NewKind = (typeof NEW_KINDS)[number]

export interface NewDraft {
  kind: NewKind
  ticket: string
  text: string
  track: boolean
  machine: string | null
}

export const EMPTY_DRAFT: NewDraft = { kind: 'feature', ticket: '', text: '', track: false, machine: null }

export const readDraft = (stored: string | null): NewDraft => {
  try {
    const value = JSON.parse(stored ?? 'null') as Partial<NewDraft> | null
    if (!value) return EMPTY_DRAFT
    return {
      kind: NEW_KINDS.find((kind) => kind === value.kind) ?? 'feature',
      ticket: typeof value.ticket === 'string' ? value.ticket : '',
      text: typeof value.text === 'string' ? value.text : '',
      track: value.track === true,
      machine: typeof value.machine === 'string' ? value.machine : null,
    }
  } catch {
    return EMPTY_DRAFT
  }
}

const TICKET = /\b([A-Z][A-Z0-9]+-\d+)\b/i
const LINKS = /https?:\/\/[^\s<>"')\]]+/g

export const ticketIn = (text: string): string | null => TICKET.exec(text)?.[1].toUpperCase() ?? null
export const linksIn = (text: string): string[] => [...new Set(text.match(LINKS) ?? [])]

export type NewRequest =
  | { do: 'track'; ticket: string; machine: string | null }
  | { do: 'create'; machine: string | null; body: { kind: WorkKind; links: string[]; notes: string; title?: string; ticket?: string } }

const firstLine = (text: string) => text.trim().split('\n')[0].slice(0, 120)

export const requestOf = (draft: NewDraft): NewRequest | null => {
  const text = draft.text.trim()
  if (draft.kind === 'feature') {
    const ticket = ticketIn(draft.ticket)
    if (!ticket) return null
    if (draft.track) return { do: 'track', ticket, machine: draft.machine }
    return { do: 'create', machine: draft.machine, body: { kind: 'ticket', ticket, links: linksIn(`${draft.ticket} ${text}`), notes: text } }
  }
  if (!text) return null
  if (draft.kind === 'bug') return { do: 'create', machine: null, body: { kind: 'alert', links: linksIn(text), notes: text } }
  return { do: 'create', machine: null, body: { kind: draft.kind, links: linksIn(text), notes: text, title: firstLine(text) } }
}

export const startLabel = (draft: NewDraft): string => {
  if (draft.kind === 'feature') return draft.track ? `Track ${ticketIn(draft.ticket) ?? 'it'}` : 'Start'
  return { bug: 'Investigate', task: 'Plan first', idea: 'Start thinking' }[draft.kind]
}
