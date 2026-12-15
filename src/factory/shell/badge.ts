import { FILTER_PARAM } from '../inbox/projectFilter'
import type { InboxRow } from '../inboxTypes'
import { placeLink } from './routes'

type CountedRow = Pick<InboxRow, 'key' | 'project' | 'title' | 'rule' | 'primary' | 'mutable' | 'signature'>

export interface BadgeLine {
  key: string
  title: string
  open: { label: string; href: string }
  dismiss: { key: string; signature: string } | null
}

const FAILURES = new Set<InboxRow['rule']>(['failed-step', 'failed-check'])

const inboxOf = (ticket: string) => placeLink('inbox', { [FILTER_PARAM]: ticket })

// The sidebar only ever opens: a row's request is sent from the Inbox, where you see what it does.
const openOf = ({ primary }: CountedRow, ticket: string): BadgeLine['open'] =>
  !primary.href ? { label: 'Show in the Inbox', href: inboxOf(ticket) } : { label: primary.kind === 'request' ? 'Open' : primary.label, href: primary.href }

export const badgeLines = (blocked: readonly CountedRow[], ticket: string): BadgeLine[] =>
  blocked
    .filter((row) => row.project === ticket)
    .map((row) => ({ key: row.key, title: row.title, open: openOf(row, ticket), dismiss: row.mutable && FAILURES.has(row.rule) ? { key: row.key, signature: row.signature } : null }))

export const badgeHref = (lines: readonly BadgeLine[], ticket: string): string => (lines.length === 1 ? lines[0].open.href : inboxOf(ticket))
