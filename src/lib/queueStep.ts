export type QueueStep = { action: 'wait' } | { action: 'start' } | { action: 'skip'; reason: string }

export interface QueuedOn {
  waitingOnRunId: string | null
  waitingOnKind: string | null
}

export const nextQueueStep = (entry: QueuedOn, current: { id: string; status: 'running' | 'done' | 'error' } | null): QueueStep => {
  if (current?.status === 'running') return { action: 'wait' }
  if (current && current.id === entry.waitingOnRunId && current.status === 'error') {
    return { action: 'skip', reason: `The ${entry.waitingOnKind ?? 'Claude'} run it waited for ended with an error or was stopped, so the restack did not start. Check that PR, then press Update the stack again.` }
  }
  return { action: 'start' }
}
