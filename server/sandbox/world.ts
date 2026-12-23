import { appendFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export interface WorldFile {
  path: string
  status: 'added' | 'modified' | 'removed' | 'renamed'
  previous?: string
  patch: string
  content?: string
}

export interface WorldPr {
  repo: string
  number: number
  title: string
  body?: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  draft?: boolean
  author?: string
  base: string
  head: string
  sha: string
  files?: WorldFile[]
  additions?: number
  deletions?: number
  createdAt?: string
  updatedAt?: string
  mergedAt?: string | null
  mergedBy?: string
  mergeSha?: string | null
  checks?: 'SUCCESS' | 'FAILURE' | 'PENDING' | null
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  mergeState?: string
  reviewDecision?: string | null
  behindParent?: boolean
  movedOffRef?: string
  restacked?: boolean
  reviewers?: string[]
  comments?: { id: number; author: string; body: string; at: string }[]
  reviews?: { id: number; author: string; state: string; body: string; at: string }[]
  reviewComments?: { id: number; author: string; body: string; path: string; line: number; at: string; replyTo?: number }[]
  commits?: { sha: string; message: string; at: string }[]
  // Runs of the Frontend Preview workflow; without it, the head commit's preview is built.
  previewRuns?: { sha: string; status: string; conclusion: string | null; at?: string }[]
  // The preview answers 502.
  previewDown?: boolean
}

export interface WorldTicket {
  id: string
  title: string
  description?: string
  state: string
  completedAt?: string
  parent?: string
  labels?: string[]
  assignee?: string
  creator?: string
  createdAt?: string
  updatedAt?: string
  prs?: string[]
  // Tickets Linear relates to this one.
  related?: string[]
  comments?: { id: string; author: string; body: string; at: string; parent?: string }[]
}

export interface World {
  viewer: string
  viewerName: string
  people: string[]
  tickets: WorldTicket[]
  prs: WorldPr[]
  herdr?: Record<string, unknown[]>
  hostsDown?: string[]
  githubDown?: boolean
  // Tickets whose next moves Linear refuses.
  failMoves?: string[]
}

export const STATES = [
  { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
  { id: 'st-todo', name: 'Todo', type: 'unstarted' },
  { id: 'st-progress', name: 'In Progress', type: 'started' },
  { id: 'st-review', name: 'In Review', type: 'started' },
  { id: 'st-qa', name: 'Ready for QA', type: 'started' },
  { id: 'st-done', name: 'Done', type: 'completed' },
  { id: 'st-canceled', name: 'Canceled', type: 'canceled' },
]

export interface WorldStore {
  read: () => World
  change: (apply: (world: World) => void) => void
  log: (entry: Record<string, unknown>) => void
}

export const worldStore = (root: string): WorldStore => {
  const file = path.join(root, 'world.json')
  const load = (): World => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as World) : { viewer: 'you', viewerName: 'You', people: [], tickets: [], prs: [] })
  // A large world takes 20 ms to parse and one page asks it a hundred times. Other programs write it too, so the file itself says when it changed.
  let known: { stamp: string; world: World } | null = null
  const read = (): World => {
    const facts = statSync(file, { throwIfNoEntry: false })
    const stamp = facts ? `${facts.ino} ${facts.mtimeMs} ${facts.size}` : ''
    if (known?.stamp !== stamp) known = { stamp, world: load() }
    return known.world
  }
  return {
    read,
    change: (apply) => {
      const world = load()
      apply(world)
      writeFileSync(`${file}.tmp`, JSON.stringify(world, null, 1))
      renameSync(`${file}.tmp`, file)
    },
    log: (entry) => appendFileSync(path.join(root, 'outward.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`),
  }
}
