import { bundledLanguages, createHighlighter, type GrammarState, type Highlighter, type ThemedToken } from 'shiki'
import githubDarkDimmed from 'shiki/themes/github-dark-dimmed.mjs'
import type { DiffLine } from './diff'

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  go: 'go',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  xml: 'xml',
  svg: 'xml',
  py: 'python',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  sql: 'sql',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cs: 'csharp',
  toml: 'toml',
  ini: 'ini',
  graphql: 'graphql',
  gql: 'graphql',
  diff: 'diff',
  tf: 'terraform',
  proto: 'proto',
}

const LANGUAGE_BY_FILENAME: Record<string, string> = { makefile: 'make', dockerfile: 'docker' }

const MAX_HIGHLIGHT_CHARS = 200_000
const THEME = 'github-diff'
const BLUE = '#6CB6FF'
const PLAIN = '#D1D7E0'
const THEME_FOREGROUND = (githubDarkDimmed.colors?.['editor.foreground'] ?? '#adbac7').toUpperCase()
const GO_FIELD_ACCESS = /\.([A-Za-z_]\w*)/g

const STRING = '#96D0FF'

const GO_LIKE_GITHUB = [
  { scope: ['source.go entity.name.import'], settings: { foreground: STRING } },
  {
    scope: [
      'source.go entity.name.function',
      'source.go support.function',
      'source.go keyword.operator',
      'source.go variable.other.property',
    ],
    settings: { foreground: BLUE },
  },
  {
    scope: ['source.go entity.name.type', 'source.go storage.type', 'source.go variable.parameter'],
    settings: { foreground: PLAIN },
  },
]

const DIFF_THEME = {
  ...githubDarkDimmed,
  name: THEME,
  tokenColors: [...(githubDarkDimmed.tokenColors ?? []), ...GO_LIKE_GITHUB],
}

let highlighter: Promise<Highlighter> | null = null

const getHighlighter = () => {
  highlighter ??= createHighlighter({
    themes: [DIFF_THEME],
    langs: [],
  })
  return highlighter
}

export const languageFor = (path: string): string | null => {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const language = LANGUAGE_BY_FILENAME[name] ?? LANGUAGE_BY_EXTENSION[name.slice(name.lastIndexOf('.') + 1)]
  return language && language in bundledLanguages ? language : null
}

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const goFieldAccess = (text: string) => {
  let html = ''
  let cursor = 0
  for (const match of text.matchAll(GO_FIELD_ACCESS)) {
    html += `${escapeHtml(text.slice(cursor, match.index + 1))}<span style="color:${BLUE}" data-nolink>${escapeHtml(match[1])}</span>`
    cursor = match.index + match[0].length
  }
  return html + escapeHtml(text.slice(cursor))
}

const NAMES_A_MEMBER = [
  'variable.other.property',
  'variable.object.property',
  'variable.other.object.property',
  'meta.object-literal.key',
  'variable.other.enummember',
]

type TokenPart = NonNullable<ThemedToken['explanation']>[number]

const namesAMember = (part: TokenPart) =>
  part.scopes.some((scope) => NAMES_A_MEMBER.some((prefix) => scope.scopeName.startsWith(prefix)))

const textHtml = (token: ThemedToken, fieldAccess: boolean) => {
  const parts = token.explanation ?? []
  if (!parts.some(namesAMember)) return fieldAccess ? goFieldAccess(token.content) : escapeHtml(token.content)
  return parts
    .map((part) => (namesAMember(part) ? `<span data-nolink>${escapeHtml(part.content)}</span>` : escapeHtml(part.content)))
    .join('')
}

const tokenHtml = (token: ThemedToken, language: string) => {
  const color = (token.color ?? THEME_FOREGROUND).toUpperCase()
  if (color === THEME_FOREGROUND) return textHtml(token, language === 'go')
  if (color === PLAIN) return textHtml(token, false)
  return `<span style="color:${color}">${textHtml(token, false)}</span>`
}

const lineHtml = (tokens: ThemedToken[] | undefined, language: string) =>
  (tokens ?? []).map((token) => tokenHtml(token, language)).join('')

const tokenizeOptions = (language: string, timeLimitMs: number) => ({
  lang: language as keyof typeof bundledLanguages,
  theme: DIFF_THEME,
  includeExplanation: 'scopeName' as const,
  tokenizeTimeLimit: timeLimitMs,
})

let reportedTimeout = false

const highlightLineByLine = (shiki: Highlighter, lines: DiffLine[], language: string, timeLimitMs: number): [number, string][] => {
  const highlighted: [number, string][] = []
  let grammarState: GrammarState | undefined
  for (const [position, line] of lines.entries()) {
    try {
      const tokens = shiki.codeToTokensBase(line.text, { ...tokenizeOptions(language, timeLimitMs), grammarState })
      grammarState = shiki.getLastGrammarState(tokens)
      highlighted.push([line.idx, lineHtml(tokens[0], language)])
    } catch (failure) {
      if (!reportedTimeout) console.debug('[pr-review] highlighting gave up, showing plain text', failure)
      reportedTimeout = true
      return [...highlighted, ...plainLines(lines.slice(position))]
    }
  }
  return highlighted
}

const highlightSide = (shiki: Highlighter, lines: DiffLine[], language: string, timeLimitMs: number): [number, string][] => {
  try {
    const tokens = shiki.codeToTokensBase(lines.map((line) => line.text).join('\n'), tokenizeOptions(language, timeLimitMs))
    return lines.map((line, position) => [line.idx, lineHtml(tokens[position], language)])
  } catch {
    return highlightLineByLine(shiki, lines, language, timeLimitMs)
  }
}

export const plainLines = (lines: DiffLine[]): Map<number, string> =>
  new Map(lines.map((line) => [line.idx, escapeHtml(line.text)]))

export const highlightLines = async (lines: DiffLine[], language: string | null, timeLimitMs = 500): Promise<Map<number, string>> => {
  const size = lines.reduce((sum, line) => sum + line.text.length, 0)
  if (!language || size > MAX_HIGHLIGHT_CHARS) return plainLines(lines)
  const shiki = await getHighlighter()
  if (!shiki.getLoadedLanguages().includes(language)) {
    await shiki.loadLanguage(language as keyof typeof bundledLanguages)
  }
  const kindOf = new Map(lines.map((line) => [line.idx, line.kind]))
  const oldSide = sideRuns(lines, 'old').flatMap((run) => highlightSide(shiki, run, language, timeLimitMs)).filter(([idx]) => kindOf.get(idx) === 'del')
  const newSide = sideRuns(lines, 'new').flatMap((run) => highlightSide(shiki, run, language, timeLimitMs))
  return new Map([...newSide, ...oldSide])
}

export const sideRuns = (lines: readonly DiffLine[], side: 'old' | 'new'): DiffLine[][] => {
  const numberOf = (line: DiffLine) => (side === 'old' ? line.oldNo : line.newNo)
  const runs: DiffLine[][] = []
  let previous: number | null = null
  for (const line of lines) {
    const number = numberOf(line)
    if (number === null) continue
    if (previous === null || number !== previous + 1) runs.push([])
    runs[runs.length - 1].push(line)
    previous = number
  }
  return runs
}
