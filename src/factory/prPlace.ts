import { shortPrTitle } from '../lib/prTitle'
import type { HubPr, HubProject } from '../hub/hub'
import { nextUp, treeRows } from '../hub/hub'

export type PrTab = 'changes' | 'claude' | 'github' | 'walkthrough' | 'preview'
export type ClaudeView = 'chat' | 'cycles' | 'ordering'
export type ChangesView = 'files' | 'review'

export interface PrPlace {
  tab: PrTab
  claude: ClaudeView
  changes: ChangesView
}

// Links and saved tabs from before the three tabs keep working.
const TABS: Record<string, Partial<PrPlace>> = {
  changes: { tab: 'changes' },
  files: { tab: 'changes', changes: 'files' },
  claude: { tab: 'claude', claude: 'chat' },
  'claude:chat': { tab: 'claude', claude: 'chat' },
  'claude:cycles': { tab: 'claude', claude: 'cycles' },
  'claude:ordering': { tab: 'claude', claude: 'ordering' },
  console: { tab: 'claude', claude: 'chat' },
  cycles: { tab: 'claude', claude: 'cycles' },
  github: { tab: 'github' },
  conversation: { tab: 'github' },
  walkthrough: { tab: 'walkthrough' },
  explain: { tab: 'walkthrough' },
  preview: { tab: 'preview' },
}

const changesView = (value: string | null): ChangesView | null => (value === 'files' ? 'files' : value === 'review' || value === 'steps' ? 'review' : null)
const claudeView = (value: string | null): ClaudeView | null => (value === 'chat' || value === 'cycles' || value === 'ordering' ? value : null)

export const placeOf = (params: URLSearchParams, lastTab: string | null): PrPlace => {
  const named = TABS[params.get('tab') ?? '']
  const found = named ?? TABS[lastTab ?? '']
  return {
    tab: found?.tab ?? 'changes',
    claude: claudeView(params.get('show')) ?? found?.claude ?? 'chat',
    changes: changesView(params.get('view') ?? params.get('mode')) ?? named?.changes ?? 'review',
  }
}

export const savedTab = (place: Pick<PrPlace, 'tab' | 'claude'>): string => (place.tab === 'claude' ? `claude:${place.claude}` : place.tab)

export const placeParams = (pr: string, place: PrPlace, step: number | null): URLSearchParams => {
  const params = new URLSearchParams({ pr, tab: place.tab, view: place.changes })
  if (place.tab === 'claude' && place.claude !== 'chat') params.set('show', place.claude)
  if (place.changes === 'review' && step !== null) params.set('step', String(step))
  return params
}

type StackPr = Pick<HubPr, 'repo' | 'number' | 'title' | 'parent' | 'state' | 'status' | 'bug' | 'tickets'>
const SLICE = /^S(\d+)\b/

export interface PrCrumbs {
  ticket: string
  project: string
  text: string | null
  next: StackPr | null
}

export const crumbsOf = (project: Pick<HubProject, 'ticket'> & { prs: StackPr[] }, repo: string, number: number): PrCrumbs | null => {
  const own = project.prs.find((pr) => pr.repo === repo && pr.number === number)
  if (!own) return null
  const others = project.prs.filter((pr) => pr !== own && pr.state === 'open')
  const child = others.find((pr) => pr.repo === repo && pr.parent === number)
  const next = child ?? nextUp(others)
  if (own.bug) return { ticket: own.tickets.find((id) => id !== project.ticket) ?? project.ticket, project: project.ticket, text: 'bug fix', next }
  const stack = project.prs.filter((pr) => !pr.bug && pr.state !== 'closed')
  const slice = SLICE.exec(own.title)?.[1]
  const at = treeRows(stack.filter((pr) => pr.repo === repo)).findIndex((row) => row.pr.number === number)
  const total = slice ? stack.filter((pr) => SLICE.test(pr.title)).length : stack.length
  return { ticket: project.ticket, project: project.ticket, text: total > 1 && (slice || at >= 0) ? (slice ? `Part ${slice} of ${Math.max(total, Number(slice))}` : `PR ${at + 1} of ${total}`) : null, next }
}

// "S3 Ad-hoc return flow [ANCR-5737]" reads as "Ad-hoc return flow": the line above already says S3 and the ticket.
export const shortTitle = (title: string): string => shortPrTitle(title, { slice: false })

// Starts with what tells two tabs apart.
export const prPageTitle = (title: string, number: number, project?: string): string => [`#${number} ${shortTitle(title)}`, project, 'Software Factory'].filter(Boolean).join(' · ')
