import type { Finding } from './itemBug'
import type { RowRun } from './rowRun'
import { ownerName } from '../lib/owner'

export interface HandOverDraft {
  to: string
  title: string
  description: string
  message: string
}

export interface HandOverRun extends RowRun, HandOverDraft {}

export const TICKET_HERE = '{ticket}'
// Linear tells some people only by their address.
export const personName = (person: string): string => {
  const [, account] = /^([^@\s]+)@\S+$/.exec(person) ?? []
  return account ? account.split(/[._+-]/).filter((part) => part.length > 1).map((part) => part[0].toUpperCase() + part.slice(1)).join(' ') || person : person
}
const firstName = (person: string) => personName(person).split(' ')[0] || 'there'

// "The form" goes on after the greeting as "the form", but a name such as QBO stays.
const goesOn = (text: string) => (/^[A-Z][a-z]* /.test(text) ? text[0].toLowerCase() + text.slice(1) : text)

export const draftOf = (item: { title: string; ticket: string | null }, finding: Pick<Finding, 'summary' | 'example'> | null, thread: string | null, to: string): HandOverDraft => ({
  to,
  title: item.title,
  description: [finding?.summary, finding?.example && `**Example:**\n${finding.example}`, thread && `**The alert:** ${thread}`].filter(Boolean).join('\n\n') || item.title,
  message: `Hi ${firstName(to)}, ${goesOn((finding?.summary || item.title).replace(/\s+/g, ' ').trim())} ${item.ticket ?? TICKET_HERE} has the cause, could you take it?`,
})

// The greeting follows the person you pick, unless you wrote your own.
export const messageFor = (draft: HandOverDraft, to: string): string => (draft.message.startsWith(`Hi ${firstName(draft.to)},`) ? `Hi ${firstName(to)},${draft.message.slice(`Hi ${firstName(draft.to)},`.length)}` : draft.message)

export const withTicket = (message: string, ticket: string, url: string | null): string => {
  const name = url ? `${ticket} (${url})` : ticket
  return message.includes(TICKET_HERE) ? message.replaceAll(TICKET_HERE, name) : message.includes(ticket) ? message : `${message.trim()}\n${name}`
}

export const handOverRows = (ticket: string | null): string[] => [...(ticket ? [] : ['ticket']), 'assign', 'dm']

export const dmPrompt = (to: string, text: string): string =>
  [
    `${ownerName()} approved this exact message in the app. Send it once, as a direct message from ${ownerName()} to ${to} in Slack, and write nothing else anywhere.`,
    `If you cannot find exactly one active person called ${to}, send nothing and say so.`,
    `Text:\n${text}`,
    'End your answer with one line of JSON and nothing after it: {"sent": "the link of the message"} or {"sent": null, "why": ""}',
  ].join('\n')
