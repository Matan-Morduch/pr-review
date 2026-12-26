import type { WorkKind } from '../../work/work'

export const NEW_KINDS = ['feature', 'bug', 'task', 'idea'] as const
export type NewKind = (typeof NEW_KINDS)[number]

export interface NewDraft {
  text: string
  // Null: what the app thinks it is.
  kind: NewKind | null
  track: boolean
  machine: string | null
}

export const EMPTY_DRAFT: NewDraft = { text: '', kind: null, track: false, machine: null }

const said = (value: unknown) => (typeof value === 'string' ? value : '')

// A draft from before the one box had the ticket in a field of its own.
export const readDraft = (stored: string | null): NewDraft => {
  try {
    const value = JSON.parse(stored ?? 'null') as (Partial<Record<keyof NewDraft | 'ticket', unknown>>) | null
    if (!value) return EMPTY_DRAFT
    const kind = NEW_KINDS.find((one) => one === value.kind) ?? null
    const ticket = kind === 'feature' ? said(value.ticket).trim() : ''
    const text = [ticket, said(value.text)].filter(Boolean).join('\n')
    return { text, kind: text ? kind : null, track: value.track === true, machine: typeof value.machine === 'string' ? value.machine : null }
  } catch {
    return EMPTY_DRAFT
  }
}

const TICKET = /\b([A-Z][A-Z0-9]+-\d+)\b/i
const LINKS = /https?:\/\/[^\s<>"')\]]+/g
const LINEAR_LINK = /https?:\/\/linear\.app\/[^\s<>"')\]]*\/issue\/([A-Z][A-Z0-9]*-\d+)[^\s<>"')\]]*/i
// Two digits at least, so "UTF-8 in names" is no ticket.
const TICKET_FIRST = /^\s*([A-Z][A-Z0-9]{1,9}-\d{2,7})\b/i

export const linksIn = (text: string): string[] => [...new Set(text.match(LINKS) ?? [])]
// The ticket the text is about: a Linear link or the id it starts with, else the first id in it.
export const ticketIn = (text: string): string | null => (LINEAR_LINK.exec(text) ?? TICKET_FIRST.exec(text) ?? TICKET.exec(text.replace(LINKS, ' ')))?.[1].toUpperCase() ?? null

const BROKEN = /\b(bugs?|broken|breaks|errors?|exceptions?|fails?|failed|failing|failure|crash(es|ed)?|wrong|incorrect|stuck|regression|(does|do|did|is|are)(n['’]t| not) (work|show|load|save|send|open|update|sync)\w*|cannot|can['’]t)\b/i
const TALK = /^\s*(ideas?\b|what if\b|maybe\b|could (we|it)\b|should (we|it)\b|how (about|could|can|should|do)\b|let['’]?s (think|talk)\b|think about\b|why\b)|\?\s*$/i

export interface Guess {
  kind: NewKind
  why: string
}

// What the text looks like. It is only a first choice: the person sees it and can change it.
export const guessOf = (text: string): Guess | null => {
  if (!text.trim()) return null
  const hosts = linksIn(text).flatMap((link) => (URL.canParse(link) ? [new URL(link).hostname] : []))
  if (hosts.some((host) => host.endsWith('slack.com'))) return { kind: 'bug', why: 'you pasted a Slack link' }
  if (hosts.some((host) => host.endsWith('sentry.io'))) return { kind: 'bug', why: 'you pasted a Sentry link' }
  const rest = text.replace(LINKS, ' ')
  const isTicket = LINEAR_LINK.test(text) || TICKET_FIRST.test(text)
  if (BROKEN.test(rest)) return { kind: 'bug', why: 'you write that something is wrong' }
  if (isTicket) return { kind: 'feature', why: 'it is a ticket' }
  if (TALK.test(rest)) return { kind: 'idea', why: 'you write a question or an idea' }
  return { kind: 'task', why: 'you write what should happen' }
}

export const kindOf = (draft: NewDraft): NewKind | null => draft.kind ?? guessOf(draft.text)?.kind ?? null

export type NewRequest =
  | { do: 'track'; ticket: string; machine: string | null }
  | { do: 'create'; machine: string | null; body: { kind: WorkKind; links: string[]; notes: string; title?: string; ticket?: string } }

const firstLine = (text: string) => text.trim().split('\n')[0].slice(0, 120)

// What you wrote beside the ticket itself.
const besideTicket = (text: string) => {
  const front = new RegExp(`^\\s*(?:${LINEAR_LINK.source}|[A-Z][A-Z0-9]+-\\d+\\b)[\\s:·,–-]*`, 'i')
  return text.replace(front, '').trim()
}

export const requestOf = (draft: NewDraft): NewRequest | null => {
  const text = draft.text.trim()
  const kind = kindOf(draft)
  if (!text || !kind) return null
  if (kind === 'feature') {
    const ticket = ticketIn(text)
    if (!ticket) return null
    if (draft.track) return { do: 'track', ticket, machine: draft.machine }
    return { do: 'create', machine: draft.machine, body: { kind: 'ticket', ticket, links: linksIn(text), notes: besideTicket(text) } }
  }
  if (kind === 'bug') return { do: 'create', machine: null, body: { kind: 'alert', links: linksIn(text), notes: text } }
  return { do: 'create', machine: null, body: { kind, links: linksIn(text), notes: text, title: firstLine(text) } }
}

export const startLabel = (draft: NewDraft): string => (kindOf(draft) === 'feature' && draft.track ? `Track ${ticketIn(draft.text) ?? 'it'}` : 'Start')
