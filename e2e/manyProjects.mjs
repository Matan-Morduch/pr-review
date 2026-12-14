// 40 projects for the sidebar, as `GET /api/hub` answers them: stacks of 1 to 48 PRs, up to 5 levels deep, 5 to 15 sub-tickets each.
const AREAS = ['Invoice returns', 'Vendor onboarding', 'Bank sync', 'Late fees', 'Proposal pricing', 'Client portal', 'Tax rates', 'Payout schedule']
const PARTS = ['when the payment method cannot be charged', 'for shared relationships', 'with history', 'on the mobile page', 'in the public API']
const REPO = 'anchor-g/mono'

export const manyProjects = (count = 40) =>
  Array.from({ length: count }, (_, at) => {
    const ticket = `SCALE-${at + 1}`
    const size = at === 0 ? 48 : 1 + ((at * 7) % 30)
    const first = 20_000 + at * 100
    const open = at === 0 ? 48 : Math.ceil(size / 3)
    const prs = Array.from({ length: size }, (_one, n) => {
      const merged = n < size - open
      const parent = n % 12 === 0 ? null : n % 12 < 5 ? first + n - 1 : first + n - (n % 12) + 1
      return { repo: REPO, number: first + n, title: `feat(go): S${n + 1} ${AREAS[n % AREAS.length].toLowerCase()} ${PARTS[n % PARTS.length]}`, url: '', author: 'alex', state: merged ? 'merged' : 'open', draft: false, baseRef: '', headRef: '', headSha: `${first + n}`, additions: 40, deletions: 3, mergedAt: null, tickets: [], parent, status: merged ? 'merged' : ['ready', 'waiting', 'claude', 'review'][n % 4], detail: '', behindParent: false, hasSession: false }
    })
    const subs = Array.from({ length: 5 + (at % 11) }, (_one, n) => ({ id: `SCALE-${1000 + at * 20 + n}`, title: `${AREAS[n % AREAS.length]}, story ${n + 1}`, state: 'In Progress', stateType: 'started', url: '', prs: prs.filter((_pr, index) => Math.floor(index / 6) === n).map((pr) => pr.number) }))
    const title = `${AREAS[at % AREAS.length]} ${PARTS[at % PARTS.length]}`
    return { ticket, title, url: '', tickets: [{ id: ticket, title, state: 'In Progress', stateType: 'started', url: '', prs: [], assignee: 'alex' }, ...subs], prs, teamPrs: [], error: null }
  })
