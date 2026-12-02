import { type DiffLine, type ParsedDiff, parsePatch } from './diff'
import { changeKeys } from './viewed'

type Language = 'go' | 'script' | 'python'

const LANGUAGE_BY_EXTENSION: Record<string, Language> = {
  go: 'go',
  ts: 'script',
  tsx: 'script',
  js: 'script',
  jsx: 'script',
  mjs: 'script',
  cjs: 'script',
  mts: 'script',
  cts: 'script',
  py: 'python',
}

const languageOf = (path: string): Language | null => LANGUAGE_BY_EXTENSION[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? null

const GO_SINGLE = /^import\s+(?:[\w.]+\s+)?["`][^"`]+["`]\s*(?:\/\/.*)?$/
const GO_BLOCK_OPEN = /^import\s*\(\s*(?:\/\/.*)?$/
const GO_BLOCK_LINE = /^\s+(?:[\w.]+\s+)?"[^"]+"\s*(?:\/\/.*)?$/
const GO_BLOCK_CLOSE = /^\)\s*$/

const SCRIPT_OPEN = /^import\b/
const SCRIPT_END = /(?:\bfrom\s+)?['"][^'"]+['"]\s*(?:with\s*\{[^}]*\}\s*)?;?\s*(?:\/\/.*)?$/
const SCRIPT_TAIL = /^\}\s*from\s+['"][^'"]+['"]\s*;?\s*$/
const SCRIPT_MEMBER = /^\s+(?:type\s+)?[\w$]+(?:\s+as\s+[\w$]+)?\s*,?\s*$/

const PYTHON_SINGLE = /^(?:import\s+[\w.]+|from\s+[\w.]+\s+import\s+[^()]+)$/

const goImports = (lines: DiffLine[]): DiffLine[] => {
  const found: DiffLine[] = []
  let insideBlock = false
  for (const line of lines) {
    const text = line.text
    if (GO_BLOCK_OPEN.test(text)) {
      insideBlock = true
      found.push(line)
    } else if (GO_BLOCK_LINE.test(text)) {
      insideBlock = true
      found.push(line)
    } else if (insideBlock && (text.trim() === '' || text.trim().startsWith('//'))) {
      found.push(line)
    } else if (insideBlock && GO_BLOCK_CLOSE.test(text)) {
      insideBlock = false
      found.push(line)
    } else {
      insideBlock = false
      if (GO_SINGLE.test(text)) found.push(line)
    }
  }
  return found
}

const scriptImports = (lines: DiffLine[]): DiffLine[] => {
  const found: DiffLine[] = []
  let open: DiffLine[] | null = null
  lines.forEach((line, position) => {
    const text = line.text
    if (open) {
      open.push(line)
      if (SCRIPT_END.test(text)) {
        found.push(...open)
        open = null
      } else if (!SCRIPT_MEMBER.test(text) && text.trim() !== '') open = null
      return
    }
    if (SCRIPT_OPEN.test(text)) {
      if (SCRIPT_END.test(text)) found.push(line)
      else open = [line]
      return
    }
    if (!SCRIPT_TAIL.test(text)) return
    const members: DiffLine[] = []
    for (let before = position - 1; before >= 0 && SCRIPT_MEMBER.test(lines[before].text); before--) members.push(lines[before])
    if (members.length === position) found.push(...members, line)
  })
  return found
}

const pythonImports = (lines: DiffLine[]): DiffLine[] => lines.filter((line) => PYTHON_SINGLE.test(line.text))

const FINDERS: Record<Language, (lines: DiffLine[]) => DiffLine[]> = { go: goImports, script: scriptImports, python: pythonImports }

export const importLineKeys = (path: string, parsed: ParsedDiff): string[] => {
  const language = languageOf(path)
  if (!language) return []
  const find = FINDERS[language]
  const keys = new Set<string>()
  for (const hunk of parsed.hunks) {
    const newSide = hunk.lines.filter((line) => line.kind !== 'del')
    const oldSide = hunk.lines.filter((line) => line.kind !== 'add')
    for (const line of [...find(newSide), ...find(oldSide)]) if (line.kind !== 'ctx') keys.add(line.key)
  }
  return [...keys]
}

interface FileWithPatch {
  path: string
  patch: string | null
}

const CODE_FILE = /\.(go|ts|tsx|js|jsx|mjs|cjs|mts|cts|py)$/i
const BUILDER_NAME = /(^|[-_.])builders?$/i

export const isBuilderFile = (path: string): boolean => {
  if (!CODE_FILE.test(path)) return false
  const folders = path.split('/')
  const file = folders.pop() ?? ''
  return BUILDER_NAME.test(file.slice(0, file.lastIndexOf('.'))) || folders.some((folder) => BUILDER_NAME.test(folder))
}

export interface SkipRules {
  imports: boolean
  builders: boolean
}

export const autoViewed = (files: FileWithPatch[], viewed: Record<string, string[]>, rules: SkipRules): Record<string, string[]> => {
  const adds: Record<string, string[]> = {}
  for (const file of files) {
    const builder = rules.builders && isBuilderFile(file.path)
    if (!builder && (!rules.imports || !file.patch)) continue
    const parsed = parsePatch(file.patch ?? '')
    const have = new Set(viewed[file.path] ?? [])
    const missing = (builder ? changeKeys(parsed.lines) : importLineKeys(file.path, parsed)).filter((key) => !have.has(key))
    if (missing.length > 0) adds[file.path] = missing
  }
  return adds
}

export const withKeysViewed = (viewed: Record<string, string[]>, adds: Record<string, string[]>): Record<string, string[]> => {
  const next = { ...viewed }
  for (const [path, keys] of Object.entries(adds)) next[path] = [...new Set([...(next[path] ?? []), ...keys])]
  return next
}

export const withImportsViewed = (files: FileWithPatch[], viewed: Record<string, string[]>): Record<string, string[]> =>
  withKeysViewed(viewed, autoViewed(files, viewed, { imports: true, builders: false }))
