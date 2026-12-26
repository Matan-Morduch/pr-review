export interface ClosePr {
  number: number
  title: string
  merged: boolean
  open: boolean
  devTested: boolean
}

const FLAG_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,}\b/g
const REPAIR = /\b(repair|migration|migrate|backfill|data fix)/i

export const flagNamesIn = (texts: readonly string[]): string[] => [...new Set(texts.flatMap((text) => text.match(FLAG_NAME) ?? []))]

// Error codes and secrets look like flag names too; only a file that registers feature flags tells them apart.
const FLAG_FILE = /feature[-_]?flags?/i
const NOT_CODE = /\.md$|[._-]test\.[a-z]+$|_test\.go$|\.cytest\./i
export const isFlagFile = (path: string): boolean => FLAG_FILE.test(path) && !NOT_CODE.test(path)
export const registeredFlags = (found: Record<string, readonly string[]>): Record<string, boolean> => Object.fromEntries(Object.entries(found).map(([name, paths]) => [name, paths.some(isFlagFile)]))

export const repairPrs =(prs: readonly ClosePr[]): ClosePr[] => prs.filter((pr) => pr.merged && REPAIR.test(pr.title))
