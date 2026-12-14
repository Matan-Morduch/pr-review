// The addresses to measure on the server that is asked, taken from its own data.
export const pagesOf = async (base) => {
  const get = (address) => fetch(`${base}/api${address}`).then((answer) => answer.json())
  const [{ projects }, { items }] = [await get('/hub'), await get('/items')]
  const prAt = (pr, tab = '') => `/?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}${tab}`
  const largest = [...projects].sort((left, right) => right.prs.length - left.prs.length)[0]
  const prs = projects.flatMap((project) => project.prs)
  const [open, merged] = ['open', 'merged'].map((state) => largest.prs.find((pr) => pr.state === state) ?? prs.find((pr) => pr.state === state))
  const items1 = Object.fromEntries(['bug', 'task', 'idea'].flatMap((kind) => { const item = items.find((one) => one.kind === kind); return item ? [[`item-${kind}`, `/?item=${encodeURIComponent(item.id)}`]] : [] }))
  return {
    inbox: '/?at=inbox',
    ...Object.fromEntries(['items', 'projects', 'pulls', 'tickets'].map((view) => [`work-${view}`, `/?at=work&view=${view}`])),
    ...Object.fromEntries(['now', 'merging', 'waiting', 'watching', 'machines', 'log', 'week'].map((view) => [`activity-${view}`, `/?at=activity&view=${view}`])),
    ...Object.fromEntries(['general', 'projects', 'review', 'inbox', 'integrations', 'machines', 'keyboard', 'device'].map((section) => [`settings-${section}`, `/?at=settings&section=${section}`])),
    'item-feature': `/?item=feature:${largest.ticket}`,
    ...items1,
    ...(open ? { 'pr-open': prAt(open), 'pr-claude': prAt(open, '&tab=claude'), 'pr-github': prAt(open, '&tab=conversation') } : {}),
    ...(merged ? { 'pr-merged': prAt(merged) } : {}),
  }
}
