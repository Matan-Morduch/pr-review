import { nextRow, retried, type RowRun, withoutLost } from '../src/factory/rowRun.ts'
import { HttpError, readJson, writeJson } from './store.ts'

const KEY = /^[A-Za-z0-9-]{8,64}$/
const KEEP = 200

export const requireKey = (value: unknown): string => {
  const key = String(value ?? '')
  if (!KEY.test(key)) throw new HttpError(400, 'Open the sheet again')
  return key
}

// The key belongs to one opening of a sheet: the same click sent twice finds its run instead of writing again.
export const createRowRuns = <T extends RowRun>(file: string) => {
  const active = new Set<string>()
  let writing: Promise<unknown> = Promise.resolve()
  const read = async (): Promise<T[]> => ((await readJson(file)) as { runs?: T[] } | null)?.runs ?? []
  const change = (apply: (runs: T[]) => T[]): Promise<T[]> => {
    const next = writing.then(async () => {
      const runs = apply(await read()).slice(-KEEP)
      await writeJson(file, { runs })
      return runs
    })
    writing = next.catch(() => undefined)
    return next
  }
  const patch = (key: string, apply: (run: T) => T) => change((runs) => runs.map((run) => (run.key === key ? apply(run) : run)))
  const stored = async (key: string): Promise<T | null> => (await read()).find((run) => run.key === key) ?? null

  const work = async (key: string, doRow: (row: string, run: T) => Promise<string>): Promise<T | null> => {
    for (;;) {
      const run = await stored(key)
      const row = run ? nextRow(run) : null
      if (!run || !row) return run
      await patch(key, (current) => ({ ...current, results: { ...current.results, [row]: { state: 'running', note: '' } } }))
      const result = await doRow(row, run).then(
        (note) => ({ state: 'done' as const, note }),
        (error: unknown) => ({ state: 'failed' as const, note: (error instanceof Error ? error.message : String(error)).slice(0, 240) }),
      )
      await patch(key, (current) => ({ ...current, results: { ...current.results, [row]: result } }))
    }
  }

  return {
    patch,
    // The newest one of an item in which something was done.
    last: async (item: string): Promise<T | null> => {
      const run = (await read()).findLast((one) => one.item === item && Object.values(one.results).some((result) => result.state === 'done'))
      return run ? withoutLost(run, active.has(run.key)) : null
    },
    find: async (key: string, item: string): Promise<T | null> => {
      const run = await stored(key)
      return run && run.item === item ? withoutLost(run, active.has(key)) : null
    },
    start: async ({ key, item, make, doRow, after }: { key: string; item: string; make: () => Promise<T>; doRow: (row: string, run: T) => Promise<string>; after: (run: T | null) => Promise<unknown> }): Promise<{ started: boolean }> => {
      if (active.has(key)) return { started: false }
      active.add(key)
      try {
        const known = await stored(key)
        if (known && known.item !== item) throw new HttpError(409, 'This belongs to another item')
        if (known) await patch(key, (run) => retried(withoutLost(run, false)))
        else {
          const run = await make()
          await change((runs) => [...runs, run])
        }
      } catch (error) {
        active.delete(key)
        throw error
      }
      void work(key, doRow)
        .then(after)
        .catch((error: unknown) => console.error(`[pr-review] the writes of ${item} stopped`, error))
        .finally(() => active.delete(key))
      return { started: true }
    },
  }
}
