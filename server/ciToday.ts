import { loadHub } from './hub.ts'
import { githubToken } from './store.ts'
import { type CiToday, ciToday } from '../src/factory/activity/activityView.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const FRESH_MS = 5 * 60_000
const WANTED_PER_PAGE = 100

let known: { at: number; ci: CiToday | null } | null = null
let reading: Promise<void> | null = null

const read = async (): Promise<CiToday> => {
  const { viewer } = await loadHub(false)
  if (!viewer) throw new Error('GitHub did not say who you are')
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const query = new URLSearchParams({ actor: viewer, created: `>=${start.toISOString()}`, per_page: String(WANTED_PER_PAGE) })
  const response = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?${query}`, {
    headers: { Authorization: `Bearer ${await githubToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'pr-review-local' },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const answer = (await response.json()) as { total_count: number; workflow_runs: { status: string | null; run_started_at?: string; updated_at: string }[] }
  return ciToday(answer.workflow_runs, answer.total_count, Date.now())
}

// One request in five minutes, and only while someone looks at Activity. The page never waits for it.
export const ciNow = (): CiToday | null => {
  if (!reading && (!known || Date.now() - known.at > FRESH_MS)) {
    reading = read()
      .then(
        (ci) => void (known = { at: Date.now(), ci }),
        (error: unknown) => {
          console.error('[pr-review] the CI runs of today could not be read', error)
          known = { at: Date.now(), ci: known?.ci ?? null }
        },
      )
      .finally(() => (reading = null))
  }
  return known?.ci ?? null
}
