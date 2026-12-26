import type { HubPr } from '../src/hub/hub.ts'
import type { BuildPr, SliceMark } from '../src/work/buildProgress.ts'
import { isHerdrBuild, prMarks, reviewableBuild, slicesWithoutPr } from '../src/work/buildReview.ts'
import { sliceSessions } from '../src/work/sessions.ts'
import { loadHub } from './hub.ts'
import { branchPr } from './sessions.ts'
import { registerTimer } from './timers.ts'
import { change, listWork } from './work.ts'

const buildPr = ({ number, title, url, headRef, draft, state, status }: HubPr): BuildPr => ({ number, title, url, headRef, draft, state, status })

export const finishHerdrBuilds = async (): Promise<string[]> => {
  const building = (await listWork()).items.filter(isHerdrBuild)
  if (building.length === 0) return []
  const { projects } = await loadHub(false)
  const reviewable: string[] = []
  for (const item of building) {
    const prs = projects.flatMap((project) => project.prs.filter((pr) => item.ticket !== null && pr.state !== 'closed' && (project.ticket === item.ticket || pr.tickets.includes(item.ticket)))).map(buildPr)
    const sessions = sliceSessions(slicesWithoutPr(item, prs), item.sessions ?? [], item.ticket)
    const opened = await Promise.all(
      Object.entries(sessions).map(async ([slice, session]): Promise<[string, SliceMark][]> => {
        const number = await branchPr(session.branch).catch(() => null)
        return number ? [[slice, { state: 'done', pr: number, note: 'Claude opened its pull request' }]] : []
      }),
    )
    const found = { ...prMarks(item, prs), ...Object.fromEntries(opened.flat()) }
    if (Object.keys(found).length === 0 && reviewableBuild(item, found).stage === item.stage) continue
    const saved = await change(item.id, (current) => reviewableBuild(current, found))
    if (saved.stage !== 'review') continue
    reviewable.push(item.id)
    console.log(`[pr-review] build of ${item.id}: every slice has a pull request, so it is in Review now`)
  }
  return reviewable
}

registerTimer({ name: 'herdr-builds', label: 'Look for pull requests of the builds', everyMs: 2 * 60_000, safety: 'outward', run: finishHerdrBuilds })
