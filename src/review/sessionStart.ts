import type { ReviewTarget } from './types'

interface Steps {
  place: () => Promise<{ machine: { id: string; name: string }; fork: boolean }>
  start: (machine: string) => Promise<{ target: ReviewTarget; run?: { id: string } }>
  told: (note: string) => void
}

export type Started = { target: ReviewTarget; runId: string | null } | { failed: string }

const reason = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

export const startSessionFor = async ({ place, start, told }: Steps): Promise<Started> => {
  let where = ''
  try {
    const spot = await place()
    where = spot.machine.name
    told(`Starting a session on ${where}…`)
    const { target, run } = await start(spot.machine.id)
    return { target, runId: run?.id ?? null }
  } catch (failure) {
    return { failed: `No session could start${where ? ` on ${where}` : ''}: ${reason(failure)}` }
  }
}
