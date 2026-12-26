import { itemLink, placeLink, routeOf } from './routes'

// The old pages and the place each one moved to. `old=1` still shows the old page, for the day something is missing in the new one.
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/
const WORK = /^w-[a-z0-9]{6,20}$/
const FINDING = /^([\w-]+)\.(\d+)$/

const ofProject = (ticket: string, params: URLSearchParams): string => {
  const finding = FINDING.exec(params.get('bug') ?? '')
  if (finding) return itemLink(`bug:dt:${finding[1]}:${finding[2]}`)
  const bug = params.get('ticket')?.toUpperCase()
  if (bug && TICKET.test(bug) && bug !== ticket) return itemLink(`bug:${bug}`)
  const improvement = params.get('improvement')
  if (improvement && /^[\w-]+$/.test(improvement)) return itemLink(`task:imp:${ticket}:${improvement}`)
  return itemLink(`feature:${ticket}`, params.get('orchestrator') ? 'chat' : undefined)
}

const isOldActivity = (params: URLSearchParams) => params.get('at') === 'activity' && !params.has('item') && ['merging', 'waiting', 'watching', 'machines', 'log', 'week'].includes(params.get('view') ?? '')

export const redirectOf = (search: string): string | null => {
  const params = new URLSearchParams(search)
  if (params.get('old') === '1' || params.has('pr') || (routeOf(search) && !isOldActivity(params))) return null
  // The Inbox is part of Work now. Its links are in notifications, in the menu bar of the Mac app and in bookmarks.
  if (params.get('at') === 'inbox') {
    params.set('at', 'work')
    return `?${params}`
  }
  // Activity had seven tabs; the machines are in Settings.
  if (params.get('at') === 'activity') {
    if (params.get('view') === 'machines') {
      params.delete('view')
      return placeLink('settings', { section: 'machines', ...Object.fromEntries([...params].filter(([name]) => name !== 'at')) })
    }
    params.set('view', params.get('view') === 'log' || params.get('view') === 'week' ? 'history' : 'now')
    return `?${params}`
  }
  const work = params.get('work') ?? ''
  if (WORK.test(work)) return itemLink(`work:${work}`)
  const kind = params.get('new')
  if (kind) return placeLink('work', { new: { ticket: 'feature', alert: 'bug', task: 'task', idea: 'idea' }[kind] ?? 'any' })
  const project = (params.get('project') ?? '').toUpperCase()
  if (TICKET.test(project)) return ofProject(project, params)
  if (params.has('prs')) return placeLink('work', { view: 'pulls' })
  if (params.has('merge')) return placeLink('activity')
  const agent = params.get('agent')
  if (agent) return placeLink('activity', { run: `job:${agent}` })
  if (params.has('agents')) return placeLink('activity')
  if (params.has('start')) return ['alerts', 'investigations'].includes(params.get('tab') ?? '') ? placeLink('work', { filter: 'alert' }) : placeLink('work', { view: 'tickets' })
  if (params.has('improve')) return placeLink('work', { filter: 'this-app' })
  return placeLink('work')
}

// Where an item was before, for the day something is missing on its new page.
export const oldPageOf = (item: { id: string; ticket: string | null; project: string | null; workId: string | null }): string | null => {
  const at = (params: Record<string, string>) => `?${new URLSearchParams({ old: '1', ...params })}`
  if (item.workId) return at({ work: item.workId })
  const [kind, from, owner, name] = item.id.split(':')
  if (kind === 'feature') return item.ticket && at({ project: item.ticket })
  if (kind === 'task' && from === 'imp') return at({ project: owner, improvement: name })
  if (!item.project) return null
  if (kind === 'bug' && from === 'dt') return at({ project: item.project, bug: `${owner}.${name}` })
  return kind === 'bug' && item.ticket ? at({ project: item.project, ticket: item.ticket }) : null
}
