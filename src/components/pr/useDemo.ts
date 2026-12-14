import type { DemoFact } from '../../factory/prOver'
import { call, useResource } from '../../factory/shell/api'
import { isSamePr, type Rollout } from '../../hub/automation'

// Where a merged PR is on its way to demo, when the app watches it.
export const useDemo = (ticket: string | null, pr: { repo: string; number: number }): { demo: DemoFact | null; checkAgain: () => Promise<void> } => {
  const { data, reload } = useResource<{ rollouts: Rollout[] }>(ticket ? `/automation?ticket=${encodeURIComponent(ticket)}` : null, 60_000)
  const rollout = data?.rollouts.find((entry) => isSamePr(entry, pr)) ?? null
  const checkAgain = async () => {
    if (!ticket || !rollout) return
    await call(`/automation/rollouts?ticket=${encodeURIComponent(ticket)}`, { ids: [rollout.id], action: 'recheck' })
    await reload()
  }
  return { demo: rollout, checkAgain }
}
