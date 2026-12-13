export interface NeverFoldRule {
  name: string
  paths: string[]
}

export interface ReviewSettings {
  foldProven: boolean
  neverFold: NeverFoldRule[]
}

export const START_REVIEW: ReviewSettings = {
  foldProven: true,
  neverFold: [
    { name: 'ledger', paths: ['ledger', 'ledgers'] },
    { name: 'billing', paths: ['billing'] },
    { name: 'migrations', paths: ['migration', 'migrations'] },
    { name: 'auth', paths: ['auth', 'oauth', 'authentication', 'authorization'] },
    { name: 'external API routes', paths: ['external api', 'externalapi', 'public api', 'publicapi', 'webhook', 'webhooks'] },
  ],
}

const MAX_RULES = 50
const MAX_PATHS = 30
const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 120) : '')

const cleanRule = (value: unknown): NeverFoldRule[] => {
  const given = (value ?? {}) as Partial<NeverFoldRule>
  const name = text(given.name)
  const paths = Array.isArray(given.paths) ? [...new Set(given.paths.map(text).filter(Boolean))].slice(0, MAX_PATHS) : []
  return name && paths.length > 0 ? [{ name, paths }] : []
}

export const readReviewSettings = (value: unknown): ReviewSettings => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Partial<ReviewSettings>
  return {
    foldProven: given.foldProven !== false,
    neverFold: Array.isArray(given.neverFold) ? given.neverFold.flatMap(cleanRule).slice(0, MAX_RULES) : START_REVIEW.neverFold,
  }
}

const wordsOf = (value: string): string[] =>
  value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)

const hasWords = (segment: string, wanted: string[]): boolean => {
  const words = wordsOf(segment)
  return wanted.length > 0 && words.some((_, at) => wanted.every((word, next) => words[at + next] === word))
}

const globOf = (pattern: string): RegExp => {
  const body = pattern
    .replace(/^\/|\/$/g, '')
    .split(/(\*\*|\*)/)
    .map((part) => (part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return new RegExp(`(^|/)${body}($|/)`, 'i')
}

// Plain words match a folder or file name that has them as whole words, so "auth" finds authService.ts but not author.ts.
// A pattern with / or * is a path, from any folder down.
const matches = (pattern: string, path: string): boolean => (/[/*]/.test(pattern) ? globOf(pattern).test(path) : path.split('/').some((segment) => hasWords(segment, wordsOf(pattern))))

export const neverFoldRule = (settings: Pick<ReviewSettings, 'neverFold'>, path: string): NeverFoldRule | null => settings.neverFold.find((rule) => rule.paths.some((pattern) => matches(pattern, path))) ?? null
