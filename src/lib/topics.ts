// What can change on the server, by name. A page says which of these it shows; the stream says which moved.
export type Versions = Record<string, number>

export type StreamMessage = { type: 'hello'; now: number; base: number; versions: Versions } | { type: 'changed'; versions: Versions } | { type: 'beat' }

export const prTopic = (pr: { repo: string; number: number }) => `pr:${pr.repo}#${pr.number}`.toLowerCase()
// GitHub's side of a pull request moved: a push, a review or comment, a check, a merge or close.
export const prGithubTopic = (pr: { repo: string; number: number }) => `github-pr:${pr.repo}#${pr.number}`.toLowerCase()
export const workTopic = (id: string) => `work:${id}`

// What the list of things that need you is made of.
export const DESK_TOPICS = ['desk', 'inbox', 'hub', 'jobs', 'work', 'runs', 'improvements', 'orchestrators', 'waits', 'merge-queue', 'alerts', 'automation', 'machines', 'herdr', 'reviews', 'improve', 'pre-review', 'preview-tests', 'proposals', 'autopilot', 'fold-audit', 'rule-proposals', 'updates-stopped', 'reopened', 'items', 'devtest-questions']
export const AGENT_TOPICS = ['jobs', 'runs', 'work', 'herdr']

const ITEM_TOPICS = [...DESK_TOPICS, 'events']
const PATHS: Record<string, readonly string[]> = {
  '/activity': [...AGENT_TOPICS, 'activity', 'machines'],
  '/activity/machines': ['machines', 'hub', 'work', 'moves'],
  '/activity/run': ['jobs', 'runs', 'work', 'activity', 'run-messages'],
  '/settings/projects': ['hub', 'machines', 'automation', 'desk', 'archived-projects', 'priorities'],
  '/agents': [...AGENT_TOPICS, 'activity'],
  '/agents/counts': AGENT_TOPICS,
  '/autopilot/follow-preview': ['autopilot', 'automation'],
  '/autopilot': ['autopilot', 'automation', 'send-queue', 'proposals', 'runs', 'jobs', 'events'],
  '/automation': ['automation', 'jobs'],
  '/automation/improvements': ['improvements', 'jobs'],
  '/automation/notices': ['automation', 'jobs'],
  '/btw': ['btw'],
  '/costs': ['events'],
  '/decisions': ['orchestrators', 'devtest-questions', 'work', 'hub'],
  '/deploy': ['deploy', 'hub', 'machines'],
  '/deploy/output': ['deploy-output', 'deploy'],
  '/desk': DESK_TOPICS,
  '/devtest-questions': ['devtest-questions', 'jobs', 'waits', 'hub'],
  '/events': ['events'],
  '/events/measures': ['events', 'review-weeks'],
  '/favorites': ['favorites'],
  '/pinned-prs': ['favorites', 'hub', 'reviews', 'runs'],
  '/fold-audit': ['fold-audit'],
  '/future-ideas': ['future-ideas'],
  '/hub': ['hub'],
  '/improve': ['improve', 'runs'],
  '/inbox': DESK_TOPICS,
  '/inbox/places': ['hub', 'work', 'automation'],
  '/item': ITEM_TOPICS,
  '/item/release/last': ['item-releases'],
  '/items': ITEM_TOPICS,
  '/jobs': ['jobs', 'runs'],
  '/machines': ['machines'],
  '/machines/team-skills': ['machines', 'team-skills'],
  '/machines/move': ['machines', 'moves'],
  '/merge-queue': ['merge-queue'],
  '/orchestrator': ['orchestrators', 'runs', 'work'],
  '/order-rules': ['order-rules', 'step-tags'],
  '/order-rules/try': ['order-try', 'runs'],
  '/priorities': ['priorities', 'cpu-groups'],
  '/proposals': ['proposals'],
  '/runs/active': ['runs'],
  '/review-steps/folds': ['step-tags'],
  '/terminal': ['herdr'],
  '/setup': ['setup', 'hub'],
  '/sign-in': ['sign-in'],
  '/sign-in/github': ['sign-in'],
  '/send-queue': ['send-queue', 'autopilot'],
  '/timers': ['timers'],
  '/updates': ['updates-stopped', 'hub'],
  '/waits': ['waits', 'runs'],
  '/work': ['work', 'runs'],
  '/work/alerts': ['alerts', 'runs'],
}

// The topics behind an address, for a page that only knows what it fetches. None: the page keeps asking on its own clock.
export const topicsOfPath = (path: string): readonly string[] => {
  const [name, query = ''] = path.split('?')
  const id = new URLSearchParams(query).get('id')
  return name === '/work/item' && id ? [workTopic(id), 'runs'] : (PATHS[name] ?? [])
}

const SILENT = new Set(['local-state', 'https-address', 'hub-kept', 'team-kept', 'ticket-names-kept'])
const NAMED: Record<string, string[]> = { projects: ['hub'], 'attached-prs': ['hub'], config: ['hub'], 'run-queue': ['runs'], 'work-alerts': ['alerts'], 'work-check': ['work'], 'vpn-checks': ['machines'] }
const PR_FILE = /^(.+?)__(.+)__(\d+)(\.review)?\.json$/
const WORK_FILE = /^(w-[a-z0-9]+)\.json$/

// A file nobody named here is its own topic, so a new store is covered the day it is added.
export const topicsOfFile = (relative: string): string[] => {
  const parts = relative.split(/[\\/]/)
  const name = parts.at(-1) ?? ''
  const folder = parts.length > 1 ? parts[0] : ''
  if (folder === 'runs') return ['runs']
  if (folder === 'work') {
    const id = WORK_FILE.exec(name)?.[1]
    return id && parts.length === 2 ? ['work', workTopic(id)] : []
  }
  const pr = PR_FILE.exec(name)
  if (pr && (folder === '' || folder === 'explain' || folder === 'evidence')) return [prTopic({ repo: `${pr[1]}/${pr[2]}`, number: Number(pr[3]) }), ...(pr[4] && folder === '' ? ['reviews'] : [])]
  if (folder !== '') return []
  const stem = name.replace(/\.jsonl?$/, '')
  if (stem === name || SILENT.has(stem)) return []
  return NAMED[stem] ?? [stem]
}
