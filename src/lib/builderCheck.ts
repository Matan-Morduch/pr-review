import { type DiffLine, parsePatch } from './diff'

const CODE_FILE = /\.(go|ts|tsx|js|jsx|mjs|cjs|mts|cts|py)$/i
const BUILDER_NAME = /(^|[-_.])builder$/i
const BUILDER_FOLDER = /^builders?$/i
const TEST_SUFFIX = /(_test|[._-](test|spec))$/i
const TEST_FOLDER = /^(__tests__|tests?|testing|testutils?|testkit|testdata|fakes?|fake-.+|mocks?|drivers?|fixtures?|orchestrators?|e2e)$/i
const TEST_SUPPORT_NAME = /(^|[-_.])(driver|fake|fixture|mock|testkit|test-?utils?)s?$/i

const stemOf = (path: string) => {
  const file = path.slice(path.lastIndexOf('/') + 1)
  return file.includes('.') ? file.slice(0, file.lastIndexOf('.')) : file
}

const foldersOf = (path: string) => path.split('/').slice(0, -1)

export const isBuilderFile = (path: string): boolean =>
  CODE_FILE.test(path) && (BUILDER_NAME.test(stemOf(path)) || foldersOf(path).some((folder) => BUILDER_FOLDER.test(folder)))

export const isTestCode = (path: string): boolean => {
  const stem = stemOf(path)
  return TEST_SUFFIX.test(stem) || TEST_SUPPORT_NAME.test(stem) || foldersOf(path).some((folder) => TEST_FOLDER.test(folder))
}

export const isBuilderTestFile = (path: string): boolean => CODE_FILE.test(path) && TEST_SUFFIX.test(stemOf(path)) && BUILDER_NAME.test(stemOf(path).replace(TEST_SUFFIX, ''))

const isProductionCode = (path: string) => CODE_FILE.test(path) && !isTestCode(path) && !isBuilderFile(path)

const CONTROL_FLOW = /^\s*(\}\s*else\b|if\b|for\b|while\b|switch\b|select\b|try\b|go\s|defer\b)/

export const builderLogicLines = (lines: DiffLine[]): DiffLine[] => lines.filter((line) => line.kind === 'add' && CONTROL_FLOW.test(line.text))

const DECLARATIONS = [/^\s*type\s+([A-Z]\w+)/, /^\s*func\s+([A-Z]\w+)\s*[(\[]/, /^\s*export\s+(?:default\s+)?(?:abstract\s+)?(?:class|function|const|let)\s+([A-Za-z_$][\w$]*)/]
const SHORTEST_NAME = 4

export const builderNames = (lines: DiffLine[]): string[] => {
  const names = new Set<string>()
  for (const line of lines) {
    if (line.kind !== 'add') continue
    for (const pattern of DECLARATIONS) {
      const name = pattern.exec(line.text)?.[1]
      if (name && name.length >= SHORTEST_NAME) names.add(name)
    }
  }
  return [...names]
}

export type BuilderRule = 'logic' | 'test-file' | 'production-use'

export interface BuilderFinding {
  rule: BuilderRule
  path: string
  line: number | null
  detail: string
}

interface FileWithPatch {
  path: string
  patch: string | null
}

const sameLanguage = (first: string, second: string) => first.endsWith('.go') === second.endsWith('.go') && first.endsWith('.py') === second.endsWith('.py')

export const builderFindings = (files: FileWithPatch[]): BuilderFinding[] => {
  const parsed = files.map((file) => ({ path: file.path, lines: parsePatch(file.patch ?? '').lines }))
  const builders = parsed.filter((file) => isBuilderFile(file.path) && !isBuilderTestFile(file.path))
  const findings: BuilderFinding[] = []
  for (const file of builders) {
    const logic = builderLogicLines(file.lines)
    if (logic.length > 0) {
      findings.push({ rule: 'logic', path: file.path, line: logic[0].newNo, detail: `${logic.length} added line${logic.length === 1 ? '' : 's'} with a condition or loop, first: ${logic[0].text.trim().slice(0, 80)}` })
    }
  }
  for (const file of parsed) {
    if (isBuilderTestFile(file.path) && file.lines.some((line) => line.kind === 'add')) findings.push({ rule: 'test-file', path: file.path, line: null, detail: 'a builder should not need its own test file' })
  }
  const declared = builders.flatMap((file) => builderNames(file.lines).map((name) => ({ name, from: file.path })))
  for (const file of parsed) {
    if (!isProductionCode(file.path)) continue
    for (const line of file.lines) {
      if (line.kind !== 'add') continue
      const used = declared.find(({ name, from }) => sameLanguage(from, file.path) && new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(line.text))
      if (used) findings.push({ rule: 'production-use', path: file.path, line: line.newNo, detail: `${used.name} from ${used.from}` })
    }
  }
  return findings
}

export interface DeclaredUse {
  file: string
  line: number
  name: string
  defFile?: string
}

export const productionUsesOf = (uses: DeclaredUse[], addedLines: (path: string) => ReadonlySet<number>): BuilderFinding[] =>
  uses
    .filter((use) => use.defFile !== undefined && isBuilderFile(use.defFile) && isProductionCode(use.file) && addedLines(use.file).has(use.line))
    .map((use) => ({ rule: 'production-use' as const, path: use.file, line: use.line, detail: `${use.name} from ${use.defFile}` }))

export const mergeFindings = (first: BuilderFinding[], second: BuilderFinding[]): BuilderFinding[] => {
  const seen = new Set<string>()
  return [...first, ...second].filter((finding) => {
    const key = `${finding.rule}|${finding.path}|${finding.line}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const RULE_TEXT: Record<BuilderRule, string> = {
  logic: 'Logic inside a builder file',
  'test-file': 'A builder has a test file',
  'production-use': 'A builder is used in production code',
}

export const findingLine = (finding: BuilderFinding): string => `${RULE_TEXT[finding.rule]}: ${finding.path}${finding.line === null ? '' : `:${finding.line}`} (${finding.detail})`
