import path from 'node:path'
import { githubGraphql } from './hub.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { bump } from './topics.ts'
import { type PrPlaceName, type PrStateName, prStateKey } from '../src/factory/outsidePrs.ts'

const FILE = path.join(DATA_DIR, 'pr-states.json')
const FRESH_MS = 5 * 60_000
const MOST_AT_ONCE = 50
const WAIT_MS = 3000
const NAME = /^[\w.-]+\/[\w.-]+$/

type Known = Record<string, { state: PrStateName; at: string }>

let known: Known | null = null
let asking: Promise<void> | null = null
let triedAt = 0

const read = async (): Promise<Known> => (known ??= ((await readJson(FILE)) as { prs?: Known } | null)?.prs ?? {})

const ask = async (places: readonly PrPlaceName[]): Promise<void> => {
  const query = `query { ${places.map(({ repo, number }, at) => `p${at}: repository(owner: ${JSON.stringify(repo.split('/')[0])}, name: ${JSON.stringify(repo.split('/')[1])}) { pullRequest(number: ${number}) { state } }`).join(' ')} }`
  const answer = await githubGraphql<Record<string, { pullRequest: { state: string } | null } | null>>(query)
  const at = new Date().toISOString()
  const before = await read()
  const found = places.flatMap((place, position): [string, Known[string]][] => {
    const state = answer[`p${position}`]?.pullRequest?.state.toLowerCase()
    return state === 'open' || state === 'merged' || state === 'closed' ? [[prStateKey(place), { state, at }]] : []
  })
  known = { ...before, ...Object.fromEntries(found) }
  await writeJson(FILE, { prs: known })
  if (found.some(([key, { state }]) => before[key]?.state !== state)) bump('hub')
}

// A merge is final, so a merged PR is never asked for again. The list does not wait long for GitHub: it shows what was known.
export const prStates = async (places: readonly PrPlaceName[]): Promise<Record<string, PrStateName>> => {
  const before = await read()
  const isOld = (place: PrPlaceName) => {
    const entry = before[prStateKey(place)]
    return !entry || (entry.state !== 'merged' && Date.now() - Date.parse(entry.at) > FRESH_MS)
  }
  const wanted = places.filter((place) => NAME.test(place.repo) && isOld(place)).slice(0, MOST_AT_ONCE)
  if (wanted.length > 0 && !asking && Date.now() - triedAt > 30_000) {
    triedAt = Date.now()
    asking = ask(wanted)
      .catch((error: unknown) => console.error('[pr-review] could not read the state of pull requests outside your projects', error))
      .finally(() => (asking = null))
  }
  if (asking) await Promise.race([asking, new Promise((resolve) => setTimeout(resolve, WAIT_MS).unref())])
  const now = await read()
  return Object.fromEntries(places.flatMap((place) => (now[prStateKey(place)] ? [[prStateKey(place), now[prStateKey(place)].state]] : [])))
}
