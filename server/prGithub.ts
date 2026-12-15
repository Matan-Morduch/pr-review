import { prGithubTopic } from '../src/lib/topics.ts'
import { createGithubCache, type Kept } from './githubCache.ts'
import { type ConversationCounts, conversationStamp, conversationStampOfLight, KEY, type Light, lightQuery, prStamp, prStampOfLight, type PrStampFacts, refOfKey } from './prStamps.ts'
import { githubGraphql, hubNow } from './hub.ts'
import { knownTeamPrs } from './inbox.ts'
import { registerTimer } from './timers.ts'
import { bump, somebodyLooks } from './topics.ts'

const RECHECK_MS = 5_000
// Older than this, a kept answer is checked before it is shown, even to a page that would take it.
const MAX_UNCHECKED_MS = 2 * 60_000
const MAX_ENTRIES = 60
const MAX_BYTES = 40 * 1024 * 1024
const WATCH_MS = 15_000
const ASKED_WITHIN_MS = 10 * 60_000
const ALL_EVERY_TICKS = 4
const WARM_EVERY_TICKS = 8
const WARM_AT_ONCE = 2
const WARM_MOST = 30
const WARM_ABOVE_POINTS = 1000
const LOW_POINTS = 500
const PRS_PER_QUERY = 40
const LIGHT_REUSE_MS = 3000

let points: number | null = null
let warnedAt = 0
const recent = new Map<string, { at: number; light: Light | null }>()

const notePoints = (remaining: number | undefined) => {
  if (typeof remaining !== 'number') return
  points = remaining
  if (remaining < LOW_POINTS && Date.now() - warnedAt > 10 * 60_000) {
    warnedAt = Date.now()
    console.warn(`[pr-review] GitHub GraphQL points left this hour: ${remaining}`)
  }
}

const askLight = async (keys: readonly string[]): Promise<void> => {
  const at = Date.now()
  for (const [key, known] of recent) if (at - known.at > 60_000) recent.delete(key)
  for (let start = 0; start < keys.length; start += PRS_PER_QUERY) {
    const group = keys.slice(start, start + PRS_PER_QUERY)
    const data = await githubGraphql<Record<string, unknown>>(lightQuery(group))
    notePoints((data.rateLimit as { remaining?: number } | undefined)?.remaining)
    const found = new Map<string, Light>()
    Object.entries(data).forEach(([alias, repository]) => {
      if (!/^repo\d+$/.test(alias) || !repository) return
      for (const [field, pr] of Object.entries(repository as Record<string, Light | null>)) if (pr) found.set(field.slice(1), pr)
    })
    for (const key of group) recent.set(key, { at, light: found.get(String(refOfKey(key).number)) ?? null })
  }
}

// One light query answers both caches: the /pr check and the /conversation check that follows it share it.
const lightOf = async (keys: readonly string[]): Promise<Map<string, Light>> => {
  const stale = keys.filter((key) => Date.now() - (recent.get(key)?.at ?? -Infinity) > LIGHT_REUSE_MS)
  if (stale.length > 0) await askLight(stale)
  return new Map(keys.flatMap((key) => {
    const light = recent.get(key)?.light
    return light ? [[key, light] as const] : []
  }))
}

const lookWith = (stampOfLight: (light: Light) => string) => async (keys: string[]) => new Map([...(await lightOf(keys))].map(([key, light]) => [key, stampOfLight(light)]))

const publish = (key: string) => {
  const { owner, repo, number } = refOfKey(key)
  bump(prGithubTopic({ repo: `${owner}/${repo}`, number }))
}

const warmCandidates = (): string[] => {
  const ours = (hubNow()?.projects ?? []).flatMap((project) => project.prs.filter((pr) => pr.state === 'open').map((pr) => `${pr.repo}#${pr.number}`.toLowerCase()))
  const team = knownTeamPrs().map((pr) => `${pr.repo}#${pr.number}`.toLowerCase())
  return [...new Set([...ours, ...team])].filter((key) => KEY.test(key)).slice(0, WARM_MOST)
}

export interface Loaders<P extends PrStampFacts, C extends { counts: ConversationCounts }> {
  pr: (key: string) => Promise<P>
  conversation: (key: string) => Promise<C>
}

export { keyOfPr, refOfKey } from './prStamps.ts'

export const createPrGithub = <P extends PrStampFacts, C extends { counts: ConversationCounts }>(loaders: Loaders<P, C>) => {
  const common = { publish, recheckMs: RECHECK_MS, maxUncheckedMs: MAX_UNCHECKED_MS, maxEntries: MAX_ENTRIES, maxBytes: MAX_BYTES }
  const prs = createGithubCache<P>({ ...common, load: loaders.pr, stamp: prStamp, look: lookWith(prStampOfLight) })
  const conversations = createGithubCache<C>({ ...common, load: loaders.conversation, stamp: (value) => conversationStamp(value.counts), look: lookWith(conversationStampOfLight) })

  let ticks = 0
  registerTimer({
    name: 'pr-github-watch',
    label: 'Open pull request pages',
    everyMs: WATCH_MS,
    safety: 'outward',
    run: async () => {
      if (!somebodyLooks()) return
      ticks += 1
      const all = ticks % ALL_EVERY_TICKS === 0
      const keysOf = (cache: typeof prs | typeof conversations) => cache.keys(all ? {} : { askedWithinMs: ASKED_WITHIN_MS })
      const prKeys = keysOf(prs)
      const conversationKeys = keysOf(conversations)
      await lightOf([...new Set([...prKeys, ...conversationKeys])])
      await prs.check(prKeys)
      await conversations.check(conversationKeys)
      if (ticks % WARM_EVERY_TICKS !== 1 || (points !== null && points < WARM_ABOVE_POINTS)) return
      const candidates = warmCandidates()
      await prs.warm(candidates, WARM_AT_ONCE)
      await conversations.warm(candidates, WARM_AT_ONCE)
    },
  })

  return {
    pr: (key: string, kept: boolean): Promise<Kept<P>> => prs.get(key, { kept }),
    conversation: (key: string, kept: boolean): Promise<Kept<C>> => conversations.get(key, { kept }),
    stats: () => ({ prs: prs.stats(), conversations: conversations.stats(), points }),
  }
}
