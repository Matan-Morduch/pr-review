import { type HubPr, withParentsAndStatus } from '../src/hub/hub.ts'
import { currentRun } from './claude.ts'
import { loadFavorites } from './favorites.ts'
import { type GithubPrNode, hubPrOf, readPrs, shownHub } from './hub.ts'

const FRESH_MS = 60_000

// What GitHub said last of each pinned PR that is in no project. In memory: it is read again after a start.
const known = new Map<string, { at: number; node: GithubPrNode | null }>()
let asking: Promise<void> | null = null

const ask = async (refs: readonly string[], now: number): Promise<void> => {
  const nodes = await readPrs(refs.map((ref) => ({ repo: ref.slice(0, ref.indexOf('#')), number: Number(ref.slice(ref.indexOf('#') + 1)) })))
  const found = new Map([...nodes].map(([key, node]) => [key.toLowerCase(), node]))
  for (const ref of refs) known.set(ref.toLowerCase(), { at: now, node: found.get(ref.toLowerCase()) ?? known.get(ref.toLowerCase())?.node ?? null })
}

const shown = async (ref: string): Promise<HubPr> => {
  const node = known.get(ref.toLowerCase())?.node
  if (!node) {
    // Pinned, but GitHub did not say anything of it yet: its row stays, so you can open or unpin it.
    const [repo, number] = ref.split('#')
    return { repo, number: Number(number), title: `PR #${number}`, url: '', author: '', state: 'open', draft: false, baseRef: '', headRef: '', headSha: '', additions: 0, deletions: 0, mergedAt: null, tickets: [], parent: null, status: 'waiting', detail: '', behindParent: false, hasSession: false }
  }
  const [{ own: _own, movedOffRef: _movedOffRef, ...pr }] = withParentsAndStatus([await hubPrOf(node)], (entry) => entry.own)
  const run = currentRun(ref.toLowerCase())
  const isWorking = pr.state === 'open' && run?.status === 'running' && run.kind !== 'order'
  return { ...pr, tickets: [], behindParent: false, ...(isWorking ? { status: 'claude' as const } : {}) }
}

// The pinned PRs that no tracked project has, such as one of somebody else that you review.
export const loadPinnedPrs = async (now = Date.now()): Promise<{ prs: HubPr[] }> => {
  const [{ items }, hub] = await Promise.all([loadFavorites(), shownHub()])
  const ours = new Set(hub.projects.flatMap((project) => project.prs.map((pr) => `${pr.repo}#${pr.number}`.toLowerCase())))
  const refs = items.flatMap((item) => (item.kind === 'pr' && !ours.has(item.ref.toLowerCase()) ? [item.ref] : []))
  await asking
  const old = refs.filter((ref) => now - (known.get(ref.toLowerCase())?.at ?? -Infinity) > FRESH_MS)
  if (old.length > 0) {
    asking = ask(old, now)
      .catch((error: unknown) => console.error('[pr-review] the pinned pull requests could not be read', error))
      .finally(() => (asking = null))
    await asking
  }
  return { prs: await Promise.all(refs.map(shown)) }
}
