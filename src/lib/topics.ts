// What can change on the server, by name. A page says which of these it shows; the stream says which moved.
export type Versions = Record<string, number>

export type StreamMessage = { type: 'hello'; now: number; base: number; versions: Versions } | { type: 'changed'; versions: Versions } | { type: 'beat' }

export const prTopic = (pr: { repo: string; number: number }) => `pr:${pr.repo}#${pr.number}`.toLowerCase()
export const workTopic = (id: string) => `work:${id}`

const SILENT = new Set(['local-state', 'https-address', 'favorites'])
const NAMED: Record<string, string[]> = { projects: ['hub'], config: ['hub'], 'run-queue': ['runs'], 'work-alerts': ['alerts'], 'work-check': ['work'] }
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
  if (pr && (folder === '' || folder === 'explain')) return [prTopic({ repo: `${pr[1]}/${pr[2]}`, number: Number(pr[3]) })]
  if (folder !== '') return []
  const stem = name.replace(/\.jsonl?$/, '')
  if (stem === name || SILENT.has(stem)) return []
  return NAMED[stem] ?? [stem]
}
