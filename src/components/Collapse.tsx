import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'

interface Stored {
  all: boolean | null
  overrides: Record<string, boolean>
}

interface CollapseApi {
  all: boolean | null
  isCollapsed: (id: string, byDefault: boolean) => boolean
  toggle: (id: string, byDefault: boolean) => void
  setAll: (collapsed: boolean) => void
}

const EMPTY: Stored = { all: null, overrides: {} }

const CollapseContext = createContext<CollapseApi>({
  all: null,
  isCollapsed: (_id, byDefault) => byDefault,
  toggle: () => undefined,
  setAll: () => undefined,
})

const storageKey = (scope: string) => `pr-review.collapsed:${scope}`

const read = (scope: string): Stored => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey(scope)) ?? 'null') as Partial<Stored> | null
    return { all: typeof stored?.all === 'boolean' ? stored.all : null, overrides: stored?.overrides ?? {} }
  } catch {
    return EMPTY
  }
}

const write = (scope: string, value: Stored) => {
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify(value))
  } catch {
    return
  }
}

export const CollapseProvider = ({ scope, children }: { scope: string; children: ReactNode }) => {
  const [stored, setStored] = useState<Stored>(() => read(scope))
  useEffect(() => setStored(read(scope)), [scope])
  const change = useCallback(
    (next: (current: Stored) => Stored) =>
      setStored((current) => {
        const value = next(current)
        write(scope, value)
        return value
      }),
    [scope],
  )
  const api = useMemo<CollapseApi>(() => {
    const isCollapsed = (id: string, byDefault: boolean) => stored.overrides[id] ?? stored.all ?? byDefault
    return {
      all: stored.all,
      isCollapsed,
      toggle: (id, byDefault) =>
        change((current) => ({
          ...current,
          overrides: { ...current.overrides, [id]: !(current.overrides[id] ?? current.all ?? byDefault) },
        })),
      setAll: (collapsed) => change(() => ({ all: collapsed, overrides: {} })),
    }
  }, [stored, change])
  return <CollapseContext.Provider value={api}>{children}</CollapseContext.Provider>
}

export const useCollapse = () => useContext(CollapseContext)

export const useCollapsed = (id: string, byDefault: boolean): [boolean, () => void] => {
  const { isCollapsed, toggle } = useCollapse()
  return [isCollapsed(id, byDefault), () => toggle(id, byDefault)]
}
