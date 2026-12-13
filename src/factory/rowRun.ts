// A few writes outside the app behind one click: each row has its own result, and a retry runs only what failed.
export type RowState = 'waiting' | 'running' | 'done' | 'failed'
export interface RowResult {
  state: RowState
  note: string
}

export interface RowRun {
  key: string
  item: string
  rows: string[]
  results: Record<string, RowResult>
  running: boolean
  at: string
  // Each row needs the one before it, so a failed row stops the rest.
  inOrder?: boolean
}

// Archive goes last, and only when everything picked worked.
export const nextRow = (run: Pick<RowRun, 'rows' | 'results' | 'inOrder'>): string | null => {
  const left = run.rows.filter((id) => run.results[id]?.state !== 'done')
  if (run.inOrder) return left[0] && run.results[left[0]]?.state !== 'failed' ? left[0] : null
  const first = left.find((id) => id !== 'archive' && run.results[id]?.state !== 'failed')
  if (first) return first
  return left.length === 1 && left[0] === 'archive' && run.results.archive?.state !== 'failed' ? 'archive' : null
}

export const failedRows = (run: Pick<RowRun, 'results'>): string[] => Object.entries(run.results).flatMap(([id, result]) => (result.state === 'failed' ? [id] : []))

export const retried = <T extends RowRun>(run: T): T => ({ ...run, results: Object.fromEntries(Object.entries(run.results).filter(([, result]) => result.state === 'done')) })

export const LOST = 'The app restarted in the middle. Look whether it went out before you try again'
// A row that was running when the app stopped may have written already, so it is never repeated without you.
export const withoutLost = <T extends RowRun>(run: T, isActive: boolean): T =>
  isActive ? { ...run, running: true } : { ...run, running: false, results: Object.fromEntries(Object.entries(run.results).map(([id, result]) => [id, result.state === 'running' ? { state: 'failed' as const, note: LOST } : result])) }
