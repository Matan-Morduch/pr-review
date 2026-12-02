import type { DiffLine, ParsedDiff } from './diff'

export type ViewedState = Readonly<Record<string, ReadonlySet<string>>>
export type ViewedWire = Record<string, string[]>

export const WHOLE_FILE_KEY = '__file__'

const EMPTY: ReadonlySet<string> = new Set()

export const viewedOf = (state: ViewedState, path: string): ReadonlySet<string> => state[path] ?? EMPTY

export const fileKeys = (lines: DiffLine[]): string[] =>
  lines.length > 0 ? lines.map((line) => line.key) : [WHOLE_FILE_KEY]

export const changeKeys = (lines: DiffLine[]): string[] =>
  lines.length > 0 ? lines.filter((line) => line.kind !== 'ctx').map((line) => line.key) : [WHOLE_FILE_KEY]

export const progressOf = (lines: DiffLine[], viewed: ReadonlySet<string>) => {
  const keys = changeKeys(lines)
  return { total: keys.length, done: keys.filter((key) => viewed.has(key)).length }
}

const isRealChange = (line: DiffLine) => line.kind !== 'ctx' && line.text.trim() !== ''

export const autoViewedKeys = (
  parsed: ParsedDiff,
  viewed: ReadonlySet<string>,
  justViewed: ReadonlySet<string>,
): string[] => {
  const unviewedKeys = (lines: DiffLine[]) => lines.filter((line) => !viewed.has(line.key)).map((line) => line.key)
  const changes = parsed.lines.filter((line) => line.kind !== 'ctx')
  const realChanges = changes.filter(isRealChange)
  const required = realChanges.length > 0 ? realChanges : changes
  if (required.length > 0 && required.every((line) => viewed.has(line.key))) return unviewedKeys(parsed.lines)

  const keys: string[] = []
  for (const hunk of parsed.hunks) {
    let noise: DiffLine[] = []
    let afterTrigger = false
    const flush = (beforeTrigger: boolean) => {
      if (afterTrigger || beforeTrigger) keys.push(...unviewedKeys(noise))
      noise = []
    }
    for (const line of hunk.lines) {
      if (!isRealChange(line)) {
        noise.push(line)
        continue
      }
      const isTrigger = justViewed.has(line.key)
      flush(isTrigger)
      afterTrigger = isTrigger
    }
    flush(false)
  }
  return keys
}

export const setViewed = (state: ViewedState, path: string, keys: string[], isViewed: boolean): ViewedState => {
  const next = new Set(viewedOf(state, path))
  for (const key of keys) {
    if (isViewed) next.add(key)
    else next.delete(key)
  }
  return { ...state, [path]: next }
}

export const toWire = (state: ViewedState): ViewedWire =>
  Object.fromEntries(
    Object.entries(state)
      .filter(([, keys]) => keys.size > 0)
      .map(([path, keys]) => [path, [...keys]]),
  )

export const fromWire = (wire: ViewedWire): ViewedState =>
  Object.fromEntries(Object.entries(wire).map(([path, keys]) => [path, new Set(keys)]))
