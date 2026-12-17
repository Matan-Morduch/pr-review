import { useEffect, useState } from 'react'
import { fetchTypeIndex, type TypeImpl, type TypeUse } from '../api'
import type { DrillTarget } from './sections'

export interface UsesByLine {
  byLine: ReadonlyMap<string, TypeUse[]>
  byDeclaration: ReadonlyMap<string, TypeUse[]>
  interfacesByMethod: ReadonlyMap<string, TypeImpl[]>
  implementationsByMethod: ReadonlyMap<string, TypeImpl[]>
  indexed: ReadonlySet<string> | null
}

const INDEXED_PATH = /\.(go|ts|tsx|mts|cts)$/

export const isTypeIndexedPath = (path: string): boolean => INDEXED_PATH.test(path)

// An index cached before TypeScript was indexed says nothing of its files and covered only Go.
export const coversFile = (index: UsesByLine, path: string): boolean => (index.indexed ? index.indexed.has(path) : path.endsWith('.go'))

const lineKey = (file: string, line: number, name: string) => `${file}|${line}|${name}`

const grouped = <T>(uses: T[], keyOf: (use: T) => string | null): Map<string, T[]> => {
  const groups = new Map<string, T[]>()
  for (const use of uses) {
    const key = keyOf(use)
    if (key === null) continue
    const group = groups.get(key)
    if (group) group.push(use)
    else groups.set(key, [use])
  }
  return groups
}

export const usesByLine = (uses: TypeUse[], impls: TypeImpl[] = [], indexed: string[] | null = null): UsesByLine => ({
  byLine: grouped(uses, (use) => lineKey(use.file, use.line, use.name)),
  byDeclaration: grouped(uses, (use) => (use.defFile && use.defLine ? lineKey(use.defFile, use.defLine, use.name) : null)),
  interfacesByMethod: grouped(impls, (impl) => lineKey(impl.file, impl.line, impl.name)),
  implementationsByMethod: grouped(impls, (impl) => lineKey(impl.ifaceFile, impl.ifaceLine, impl.name)),
  indexed: indexed ? new Set(indexed) : null,
})

export const interfacesOf = (index: UsesByLine, file: string, line: number, name: string): TypeImpl[] =>
  index.interfacesByMethod.get(lineKey(file, line, name)) ?? []

export const implementationsOf = (index: UsesByLine, file: string, line: number, name: string): TypeImpl[] =>
  index.implementationsByMethod.get(lineKey(file, line, name)) ?? []

export const implementsNotes = (index: UsesByLine): Map<string, string> => {
  const notes = new Map<string, string>()
  for (const impls of index.interfacesByMethod.values()) {
    const [first] = impls
    notes.set(`${first.file}|${first.line}`, `implements ${impls.map((impl) => `${impl.iface}.${impl.name}`).join(', ')}`)
  }
  return notes
}

export const usesOfDeclaration = (index: UsesByLine, file: string, line: number, name: string): TypeUse[] =>
  index.byDeclaration.get(lineKey(file, line, name)) ?? []

export const useAt = (index: UsesByLine, file: string, line: number | null, name: string, column: number | null): TypeUse | null => {
  const candidates = line === null ? [] : (index.byLine.get(lineKey(file, line, name)) ?? [])
  if (candidates.length === 0) return null
  if (column === null) return candidates.length === 1 ? candidates[0] : null
  return candidates.reduce((best, use) => (Math.abs(use.col - column) < Math.abs(best.col - column) ? use : best))
}

export const fieldNamesDeclaredIn = (index: UsesByLine, isShown: (file: string, line: number) => boolean): string[] => {
  const names = new Set<string>()
  for (const [use] of index.byDeclaration.values()) {
    if (use.kind === 'field' && use.defFile && use.defLine && isShown(use.defFile, use.defLine)) names.add(use.name)
  }
  return [...names].sort()
}

const MEMBER_NAME = /(<span[^>]*\bdata-nolink[^>]*>)(\w+)(<\/span>)/g

export const linkFieldAccess = (html: string, fields: ReadonlySet<string>): string =>
  fields.size === 0
    ? html
    : html.replace(MEMBER_NAME, (whole: string, open: string, name: string, close: string) =>
        fields.has(name) ? `${open}<span class="drill" data-sym="${name}" title="⌘-click to open its declaration">${name}</span>${close}` : whole,
      )

export const drillableNames = (index: UsesByLine, isShown: (file: string, line: number) => boolean): Map<string, Set<string>> => {
  const shown = new Map<string, boolean>()
  const isShownOnce = (file: string, line: number) => {
    const key = `${file}|${line}`
    const known = shown.get(key)
    if (known !== undefined) return known
    const answer = isShown(file, line)
    shown.set(key, answer)
    return answer
  }
  const names = new Map<string, Set<string>>()
  const add = (file: string, line: number, name: string) => {
    const key = `${file}|${line}`
    names.set(key, (names.get(key) ?? new Set<string>()).add(name))
  }
  for (const uses of index.byLine.values()) {
    for (const use of uses) {
      if (!use.defFile || !use.defLine || !isShownOnce(use.defFile, use.defLine)) continue
      add(use.file, use.line, use.name)
      add(use.defFile, use.defLine, use.name)
    }
  }
  return names
}

export const namesDeclaredOutside = (index: UsesByLine, isInReview: (file: string, line: number) => boolean): Map<string, Set<string>> => {
  const names = new Map<string, Set<string>>()
  const add = (file: string, line: number, name: string) => {
    const key = `${file}|${line}`
    names.set(key, (names.get(key) ?? new Set<string>()).add(name))
  }
  for (const uses of index.byLine.values()) {
    for (const use of uses) {
      if (!use.defFile || !use.defLine || isInReview(use.defFile, use.defLine)) continue
      add(use.file, use.line, use.name)
      add(use.defFile, use.defLine, use.name)
    }
  }
  return names
}

const DRILL_LINK = /<span class="drill" data-sym="(\w+)"[^>]*>(\w+)<\/span>/g
const OUTSIDE_LINK = '<span class="drill drill-outside" '

export const keepLinksOf = (html: string, names: ReadonlySet<string> | null, outside: ReadonlySet<string> | null = null): string =>
  names === null && outside === null
    ? html
    : html.replace(DRILL_LINK, (whole: string, name: string, text: string) => {
        if (names !== null && !names.has(name)) return text
        return outside?.has(name) ? OUTSIDE_LINK + whole.slice('<span class="drill" '.length) : whole
      })

const baseName = (file: string) => file.slice(file.lastIndexOf('/') + 1)
const folderName = (file: string) => file.split('/').slice(-2, -1)[0] ?? ''

export const targetsOfUse = (use: TypeUse, targets: DrillTarget[]): DrillTarget[] => {
  if (!use.defFile || !use.defLine) return []
  const ending = ` · ${baseName(use.defFile)}:${use.defLine}`
  const folder = folderName(use.defFile)
  return targets.filter((target) => target.label.endsWith(ending) && target.directory === folder)
}

export const describeElsewhere = (use: TypeUse): string =>
  use.defFile && use.defLine
    ? `${use.name} is declared in ${use.defFile}:${use.defLine}, which this PR does not change`
    : `${use.name} is declared outside this repository`

interface Wanted {
  ref: string
  worktree: string
  headSha: string
  files: string[]
}

export interface TypeIndexState {
  index: UsesByLine | null
  status: 'off' | 'reading' | 'ready' | 'unavailable'
  reason: string | null
  retry: () => void
}

const loaded = new Map<string, UsesByLine>()
const failed = new Map<string, string>()

export const useTypeIndex = (wanted: Wanted | null): TypeIndexState => {
  const key = wanted ? JSON.stringify([wanted.worktree, wanted.headSha, wanted.files]) : null
  const [, setVersion] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const retry = () => setAttempt((count) => count + 1)
  useEffect(() => {
    if (!key || !wanted || loaded.has(key)) return
    let current = true
    if (failed.delete(key)) setVersion((count) => count + 1)
    fetchTypeIndex(wanted.ref, wanted.worktree, wanted.headSha, wanted.files)
      .then((index) => {
        if (index.uses.length === 0) failed.set(key, index.errors[0] ?? 'the type checker found nothing in the changed files')
        else loaded.set(key, usesByLine(index.uses, index.impls ?? [], index.indexed ?? null))
      })
      .catch((error: unknown) => failed.set(key, error instanceof Error ? error.message : String(error)))
      .finally(() => {
        if (current) setVersion((version) => version + 1)
      })
    return () => {
      current = false
    }
  }, [key, attempt])
  if (!key) return { index: null, status: 'off', reason: null, retry }
  const index = loaded.get(key) ?? null
  if (index) return { index, status: 'ready', reason: null, retry }
  const reason = failed.get(key) ?? null
  return { index: null, status: reason ? 'unavailable' : 'reading', reason, retry }
}
