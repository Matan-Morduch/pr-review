// The addresses to measure on the server that is asked, taken from its own data.
export const pagesOf = async (base) => {
  const get = (address) => fetch(`${base}/api${address}`).then((answer) => answer.json())
  const [{ projects }, { items }] = [await get('/hub'), await get('/items')]
  const prAt = (pr, tab = '') => `/?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}${tab}`
  const largest = [...projects].sort((left, right) => right.prs.length - left.prs.length)[0]
  const prs = projects.flatMap((project) => project.prs)
  const [open, merged] = ['open', 'merged'].map((state) => largest.prs.find((pr) => pr.state === state) ?? prs.find((pr) => pr.state === state))
  // A PR with a review order: the steps, their lines and what is written on them are measured there.
  let steps
  for (const pr of [...prs].sort((left, right) => Number(right.state === 'open') - Number(left.state === 'open'))) {
    const { review } = await get(`/review?ref=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`)
    if ((review?.cycles?.at(-1)?.sections?.length ?? 0) > 20 && (steps = pr)) break
  }
  const items1 = Object.fromEntries(['bug', 'task', 'idea'].flatMap((kind) => { const item = items.find((one) => one.kind === kind); return item ? [[`item-${kind}`, `/?item=${encodeURIComponent(item.id)}`]] : [] }))
  return {
    inbox: '/?at=inbox',
    ...Object.fromEntries(['items', 'projects', 'pulls', 'tickets'].map((view) => [`work-${view}`, `/?at=work&view=${view}`])),
    ...Object.fromEntries(['now', 'merging', 'waiting', 'watching', 'machines', 'log', 'week'].map((view) => [`activity-${view}`, `/?at=activity&view=${view}`])),
    ...Object.fromEntries(['general', 'projects', 'review', 'inbox', 'integrations', 'machines', 'keyboard', 'device'].map((section) => [`settings-${section}`, `/?at=settings&section=${section}`])),
    'item-feature': `/?item=feature:${largest.ticket}`,
    ...items1,
    ...(open ? { 'pr-open': prAt(open), 'pr-claude': prAt(open, '&tab=claude'), 'pr-github': prAt(open, '&tab=conversation') } : {}),
    ...(steps ? { 'pr-steps': prAt(steps) } : {}),
    ...(merged ? { 'pr-merged': prAt(merged) } : {}),
  }
}
