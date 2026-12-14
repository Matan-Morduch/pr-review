import { type ReactNode, useEffect, useState } from 'react'
import type { PrData } from '../../api'
import { Menu } from '../../factory/ui/kit'
import { type PrCrumbs, shortTitle } from '../../factory/prPlace'
import { itemLink } from '../../factory/shell/routes'
import { NamedTicket, ProjectPath } from '../../factory/ui/ProjectPath'
import { usePlaces } from '../../factory/usePlaces'
import { prLink } from '../../hub/hub'
import { keyPressed } from '../../lib/settings'
import { ActionButton } from '../ActionButton'
import { useCollapse } from '../Collapse'

interface TopProps {
  data: PrData
  crumbs: PrCrumbs | null
  tickets: string[]
  onTicket: (id: string) => void
  children: ReactNode
}

export const PrTop = ({ data, crumbs, tickets, onTicket, children }: TopProps) => {
  const places = usePlaces()
  const found = places.ofPr({ repo: `${data.ref.owner}/${data.ref.repo}`, number: data.ref.number })
  const place = found.project || found.sub || tickets.length === 0 ? found : places.of(tickets[0])
  const also = tickets.filter((id) => id !== place.project?.id && id !== place.sub?.id)
  const sub = place.sub
  const parts = [
    ...(place.project || (sub && places.ready) ? [<ProjectPath key="place" place={place} href={place.project ? itemLink(`feature:${place.project.id}`) : undefined} onSub={sub ? () => onTicket(sub.id) : undefined} />] : []),
    ...(places.ready ? also : []).map((id) => (
      <button key={id} type="button" onClick={() => onTicket(id)} title="Read the ticket here: description, comments, and what Claude found and did">
        also <NamedTicket id={id} name={places.nameOf(id)} />
      </button>
    )),
    ...(crumbs?.text ? [<a key="stack" href={itemLink(`feature:${crumbs.project}`)}>{crumbs.text}</a>] : []),
    ...(crumbs?.next ? [<a key="next" href={prLink(crumbs.next)}>Next: #{crumbs.next.number}</a>] : []),
  ]
  return (
    <header className="sf pr-top">
      <div className="pr-top-text">
        {parts.length > 0 && <nav className="pr-crumbs" aria-label="Where this PR sits">{parts.flatMap((part, at) => (at === 0 ? [part] : [<span key={`dot-${at}`}>·</span>, part]))}</nav>}
        <h1 title={data.pr.title}>
          {shortTitle(data.pr.title)}{' '}
          <a href={data.pr.url} target="_blank" rel="noreferrer">
            #{data.ref.number}
          </a>
        </h1>
      </div>
      <div className="sf-right">{children}</div>
    </header>
  )
}

export interface MoreItem {
  id: string
  label: ReactNode
  hint?: string
  confirm?: string
  danger?: boolean
  disabled?: boolean
  run: () => unknown
}

const Item = ({ item }: { item: MoreItem }) => {
  const [sure, setSure] = useState(false)
  return (
    <ActionButton
      className={item.danger ? 'sf-btn danger pr-more' : 'pr-more'}
      title={item.hint}
      disabled={item.disabled}
      onClick={(event) => {
        if (!item.confirm || sure) return item.run()
        event.stopPropagation()
        setSure(true)
      }}
    >
      {sure ? item.confirm : item.label}
    </ActionButton>
  )
}

export const MoreMenu = ({ groups, conversations }: { groups: MoreItem[][]; conversations: number }) => {
  const { all, setAll } = useCollapse()
  const hidden = all === true
  const view: MoreItem = { id: 'conversations', label: `${hidden ? 'Show' : 'Hide'} conversations (${conversations})`, hint: 'Every comment and question on one line each', disabled: conversations === 0, run: () => setAll(!hidden) }
  return (
    <Menu label="More about this PR">
      {groups
        .map((group, at) => (at === 0 ? [...group, view] : group))
        .filter((group) => group.length > 0)
        .flatMap((group, at) => [...(at > 0 ? [<hr key={`line-${at}`} />] : []), ...group.map((item) => <Item key={item.id} item={item} />)])}
    </Menu>
  )
}

export const ConversationKeys = ({ active, overLine }: { active: boolean; overLine: () => boolean }) => {
  const { all, setAll } = useCollapse()
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (!keyPressed('toggleConversations', event) || document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      if (keyPressed('commentLine', event) && overLine()) return
      event.preventDefault()
      setAll(all !== true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, all, setAll, overLine])
  return null
}
