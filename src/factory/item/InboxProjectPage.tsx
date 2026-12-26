import type { ReactNode } from 'react'
import { useNames } from '../../hub/useNames'
import { FILTER_PARAM } from '../inbox/projectFilter'
import type { InboxProject } from '../inboxProject'
import type { InboxAction, InboxRow } from '../inboxTypes'
import { openNew } from '../new/openNew'
import { placeLink } from '../shell/routes'
import { Btn, Group, Label, LinkBtn, NextLine, Pill, Row } from '../ui/kit'

// Only links are followed here: what sends something stays on Work, where it is said what it does.
const ActionLink = ({ action, inbox, look }: { action: InboxAction; inbox: string; look?: 'primary' }) => (
  <LinkBtn look={look} href={action.kind === 'open' && action.href ? action.href : inbox}>
    {action.kind === 'open' && action.href ? action.label : 'Open on Work'}
  </LinkBtn>
)

const Rows = ({ label, rows, inbox }: { label: string; rows: InboxRow[]; inbox: string }): ReactNode =>
  rows.length > 0 && (
    <>
      <Label>
        {label} · {rows.length}
      </Label>
      <Group label={label} lines>
        {rows.map((row) => (
          <Row key={row.key} tone={row.tone} title={row.pr && row.name ? `#${row.pr.number} ${row.name}` : row.title} detail={row.title} actions={<ActionLink action={row.primary} inbox={inbox} />} />
        ))}
      </Group>
    </>
  )

export const InboxProjectPage = ({ project }: { project: InboxProject }) => {
  const { nameOf } = useNames()
  const { ticket, next } = project
  const inbox = placeLink('work', { [FILTER_PARAM]: ticket })
  return (
    <div className="sf-item">
      <div className="sf-item-main">
        <header className="sf-item-head">
          <h1>{nameOf(ticket, project.title)}</h1>
          <div className="sf-item-meta">
            <Pill>Feature</Pill>
            <span className="sf-muted">{ticket} · not in your work yet</span>
          </div>
        </header>
        <NextLine tone={next.tone} text={next.text} sub={next.sub} action={<ActionLink action={next.action} inbox={inbox} look="primary" />} />
        <section aria-label="Stack" className="sf-item-part">
          <Rows label="Needs you" rows={project.blocked} inbox={inbox} />
          <Rows label="New for you" rows={project.fresh} inbox={inbox} />
        </section>
      </div>
      <aside className="sf-chat" aria-label="Chat with Claude">
        <header>
          <span className="sf-chat-who">Claude on the project</span>
        </header>
        <ol>
          <li>
            <p className="sf-muted">Claude has no conversation about this project yet. Add it to your work to get one. Nothing starts until you write.</p>
            <Btn look="primary" onClick={() => openNew('feature', { ticket, track: true })}>
              Track {ticket}…
            </Btn>
          </li>
        </ol>
      </aside>
    </div>
  )
}
