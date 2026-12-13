import type { DiffLine } from '../../lib/diff'
import { doubt, type PrFile, type Proof, type PrText, type StepKeys } from '../mechanical'
import { type Code, declares, nextOf, prevOf } from './declarations'
import { closingOf, type Language, mayHoldTags, type Token, tokensOf } from './tokens'

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const isTest = (path: string) => /(_test\.go|\.(test|spec|cytest)\.[cm]?[jt]sx?)$/.test(path)
const PLACE_MATTERS = /(^|\/)(pages|app|routes|api|migrations?|functions|handlers|testdata|public|static)\//i
const READS_ITS_PLACE = /__dirname|__filename|import\.meta|(?:require|import)\s*\(\s*['"`]\./
const PLATFORM = /_(aix|android|darwin|dragonfly|freebsd|illumos|ios|js|linux|netbsd|openbsd|plan9|solaris|unix|wasip1|windows|386|amd64|arm|arm64|loong64|mips\w*|ppc64\w*|riscv64|s390x|wasm)(_test)?\.go$/

// GitHub shows no lines for a file that only got a new place.
export const proveWholeMove = (paths: readonly string[], pr: PrText): Proof => {
  for (const path of paths) {
    const file = pr.get(path)
    if (!file?.previousPath || file.status !== 'renamed' || file.diff.lines.length > 0) return doubt(`${path} shows no lines, so there is nothing to compare.`)
    if (!file.language) return doubt(`${path} is not code this check can read.`)
    if (folderOf(path) === folderOf(file.previousPath) || nameOf(path) !== nameOf(file.previousPath)) return doubt('The file got another name, and tools can read a file name.')
    if (file.language === 'go') return doubt('The file is in another Go package now, so the same words can mean something else.')
    if (PLACE_MATTERS.test(path) || PLACE_MATTERS.test(file.previousPath)) return doubt('The folder of this file decides what it does.')
    if (file.newTokens === null || bindingsOf(file, 'after').size !== bindingsOf(file, 'before').size) return doubt(`${path} could not be read.`)
    if (READS_ITS_PLACE.test(file.source ?? '')) return doubt('The file reads something from its own place.')
    const before = bindingsOf(file, 'before')
    for (const [name, origin] of bindingsOf(file, 'after')) if (!origin.startsWith(`${ownOrigin(path)}#`) && before.get(name) !== origin) return doubt('An import of the file means another file from its new place.')
  }
  return paths.length > 0 ? { proven: true, kind: 'move', note: `Moved from ${folderOf(pr.get(paths[0])?.previousPath ?? '') || 'the root'}, nothing in it changed` } : doubt('It holds no lines.')
}

/* ---------- what a name means in a file ---------- */

const resolved = (from: string, module: string): string => {
  if (!module.startsWith('.')) return module
  const parts = folderOf(from).split('/').filter(Boolean)
  for (const part of module.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return `/${parts.join('/').replace(/\.[cm]?[jt]sx?$/, '')}`
}

const ownOrigin = (path: string) => resolved(path, `./${nameOf(path)}`)

const unquoted = (text: string) => text.slice(1, -1)

const goImports = (tokens: readonly Token[]): Map<string, string> => {
  const found = new Map<string, string>()
  tokens.forEach((token, index) => {
    if (token.kind !== 'string') return
    const opener = token.inside === null ? tokens.findLast((before, at) => at < index && before.text === 'import' && before.line === token.line) : token.inside > 0 && tokens[token.inside].text === '(' && tokens[token.inside - 1].text === 'import'
    if (!opener) return
    const path = unquoted(token.text)
    const alias = tokens[index - 1]?.line === token.line && (tokens[index - 1].kind === 'name' || tokens[index - 1].text === '.') ? tokens[index - 1].text : null
    // Without an alias the name is the package clause of the other folder, which is not known here, so every part of the path counts.
    const put = (name: string) => found.set(name, [...(found.get(name)?.split(' ') ?? []), path].sort().join(' '))
    if (alias) put(alias)
    else for (const part of new Set(path.split(/[/.-]/))) put(part)
  })
  return found
}

const scriptImports = (path: string, tokens: readonly Token[]): Map<string, string> | null => {
  const found = new Map<string, string>()
  for (let index = 0; index < tokens.length; index++) {
    if (tokens[index].text !== 'import' || tokens[index].kind !== 'keyword' || tokens[index].inside !== null || tokens[index + 1]?.text === '(' || tokens[index + 1]?.text === '.') continue
    const end = tokens.findIndex((token, at) => at > index && token.kind === 'string')
    if (end === -1) return null
    const module = resolved(path, unquoted(tokens[end].text))
    for (let at = index + 1; at < end; at++) {
      const { kind, text, inside } = tokens[at]
      if (kind !== 'name' || tokens[at + 1]?.text === 'as') continue
      const aliased = tokens[at - 1]?.text === 'as' ? tokens[at - 2]?.text : text
      found.set(text, `${module}#${inside === null ? (aliased === '*' ? '*' : 'default') : aliased}`)
    }
    index = end
  }
  return found
}

const bindingsOf = (file: PrFile, side: 'before' | 'after'): Map<string, string> => {
  const tokens = (side === 'before' ? file.oldTokens : file.newTokens) ?? []
  const path = side === 'before' ? (file.previousPath ?? file.path) : file.path
  if (file.language === 'go') return goImports(tokens)
  const found = scriptImports(path, tokens) ?? new Map<string, string>()
  const code: Code = { tokens, language: 'script', tags: mayHoldTags(path) }
  const own = ownOrigin(path)
  tokens.forEach((token, index) => {
    if (token.kind === 'name' && token.inside === null && declares(code, index) !== null) found.set(token.text, `${own}#${token.text}`)
  })
  return found
}

/* ---------- blocks ---------- */

const runsOf = (file: PrFile, own: ReadonlySet<string> | null): DiffLine[][] => {
  const runs: DiffLine[][] = []
  for (const hunk of file.diff.hunks) {
    let open: DiffLine[] | null = null
    for (const line of hunk.lines) {
      if (line.kind === 'ctx' || (own && !own.has(line.key))) open = null
      else if (open && open[0].kind === line.kind) open.push(line)
      else runs.push((open = [line]))
    }
  }
  return runs
}

const withoutEdges = (lines: DiffLine[]): DiffLine[] => {
  const first = lines.findIndex((line) => line.text.trim() !== '')
  const last = lines.findLastIndex((line) => line.text.trim() !== '')
  return first === -1 ? [] : lines.slice(first, last + 1)
}

const textOf = (lines: readonly DiffLine[]) => lines.map((line) => line.text).join('\n')

interface Place {
  file: PrFile
  from: number
  to: number
}

const numberOf = (line: DiffLine) => (line.kind === 'del' ? line.oldNo : line.newNo) ?? 0

const placesOfText = (pr: PrText, kind: 'add' | 'del', text: string): Place[] => {
  const wanted = text.split('\n')
  const found: Place[] = []
  for (const file of pr.values()) {
    const lines = file.diff.lines.filter((line) => line.kind === kind)
    for (let at = 0; at + wanted.length <= lines.length; at++) {
      const isHere = wanted.every((line, offset) => lines[at + offset].text === line && numberOf(lines[at + offset]) === numberOf(lines[at]) + offset)
      if (isHere) found.push({ file, from: numberOf(lines[at]), to: numberOf(lines[at]) + wanted.length - 1 })
    }
  }
  return found
}

const ASIDE = new Set([';', ','])

// Only whole declarations may move: the order of anything else can matter.
const declarationsDoubt = (text: string, language: Language, sameFile: boolean): string | null => {
  const tokens = tokensOf(text, language)
  if (!tokens) return 'The block is not whole.'
  const code: Code = { tokens, language, tags: false }
  let at = tokens[0]?.kind === 'comment' ? nextOf(code, 0) : 0
  if (!tokens[at]) return 'Only comments moved.'
  while (tokens[at]) {
    if (ASIDE.has(tokens[at].text)) {
      at = nextOf(code, at)
      continue
    }
    const start = at
    while (['export', 'async', 'declare', 'abstract'].includes(tokens[at]?.text)) at = nextOf(code, at)
    const word = tokens[at]?.text
    if (tokens[start].spaced && start > 0 && tokens[prevOf(code, start)].endLine === tokens[start].line) return 'The block is not a list of whole declarations.'
    if (!['func', 'function', 'type', 'interface', 'class', 'enum', 'const', 'var'].includes(word) || (language === 'script' && word === 'var')) return 'Something other than a whole declaration moved, and its order may matter.'
    if (word === 'func' && tokens[nextOf(code, at)]?.text === 'init') return 'An init function moved, and its order matters.'
    // A new line at the outer level that starts a new declaration ends this one.
    let end = nextOf(code, at)
    while (tokens[end] && !(tokens[end].inside === null && tokens[prevOf(code, end)].endLine < tokens[end].line && /^(?:export|async|declare|abstract|func|function|type|interface|class|enum|const|let|var|import|if|for|while|switch|return|try|throw|await|new|go|defer|package)$/.test(tokens[end].text) && tokens[end].kind === 'keyword')) end = nextOf(code, end)
    const body = tokens.slice(at, end)
    if (word === 'const' || word === 'var') {
      const runs = body.some((token, index) => (token.text === '(' && body[index - 1]?.kind === 'name') || ['new', 'await', 'func'].includes(token.text) || token.text.endsWith('${'))
      const isArrow = language === 'script' && isArrowFunction(body)
      if (runs && !isArrow) return 'A value that is worked out when the file loads moved, and its order may matter.'
      if (language === 'script' && sameFile) return 'A constant moved inside its file, and it must come before its first use.'
      if (language === 'script' && !isArrow && body.filter((token) => token.text === '=').length > 1) return 'A value that is worked out when the file loads moved, and its order may matter.'
    }
    if (word === 'class' && (sameFile || body.some((token) => token.text === 'static' || token.text === 'extends' || token.text === '@'))) return 'A class moved, and it must come before its first use.'
    if (language === 'script' && word !== 'const' && word !== 'type') {
      const open = body.findIndex((token) => token.text === '{' && token.inside === null)
      if (open === -1 || closingOf(tokens, at + open) !== lastOf(code, end)) return 'The block is not a list of whole declarations.'
    }
    if (language === 'go' && word === 'func') {
      const last = tokens[lastOf(code, end)]
      if (last.text !== '}') return 'The block is not a list of whole declarations.'
    }
    at = end
  }
  return null
}
const lastOf = (code: Code, end: number) => (code.tokens[end] ? prevOf(code, end) : code.tokens.findLastIndex((token) => token.kind !== 'comment' && token.text !== ';'))

// const name = (a, b) => … : nothing in it runs until somebody calls it.
const isArrowFunction = (body: readonly Token[]): boolean => {
  const equals = body.findIndex((token, index) => token.text === '=' && body[index + 1]?.text !== '>' && token.inside === body[0].inside)
  if (equals === -1) return false
  let at = equals + 1
  if (body[at]?.text === 'async') at++
  if (body[at]?.kind === 'name') return body[at + 1]?.text === '=' && body[at + 2]?.text === '>'
  if (body[at]?.text !== '(') return false
  let depth = 0
  for (; at < body.length; at++) {
    if (body[at].text === '(') depth++
    if (body[at].text === ')' && --depth === 0) break
  }
  return body[at + 1]?.text === '=' && body[at + 2]?.text === '>'
}

const atOuterLevel = (tokens: readonly Token[] | null, { from, to }: Place): boolean => {
  if (!tokens) return false
  const inBlock = tokens.filter((token) => token.line >= from && token.endLine <= to)
  const across = tokens.some((token) => (token.line < from && token.endLine >= from) || (token.line <= to && token.endLine > to))
  return inBlock.length > 0 && !across && inBlock[0].inside === null && inBlock[inBlock.length - 1].inside === null
}

const sameMeaning = (source: Place, target: Place, text: string, moved: ReadonlySet<string>): string | null => {
  const language = target.file.language ?? 'script'
  const before = bindingsOf(source.file, 'before')
  const after = bindingsOf(target.file, 'after')
  const tokens = tokensOf(text, language) ?? []
  if (language === 'go' && before.get('.') !== after.get('.')) return 'The two files import different names without a prefix.'
  if (language === 'script' && READS_ITS_PLACE.test(text)) return 'The block reads something from its own place.'
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'name' || (tokens[index - 1]?.text === '.' && tokens[index - 2]?.text !== '.')) continue
    const was = before.get(token.text)
    const is = after.get(token.text)
    if (language === 'go' && tokens[index + 1]?.text !== '.') continue
    const follows = moved.has(token.text) && was === `${ownOrigin(source.file.previousPath ?? source.file.path)}#${token.text}` && is !== undefined
    if (was !== is && !follows) return `\`${token.text}\` may mean something else in ${nameOf(target.file.path)}.`
  }
  return null
}

const pairDoubt = (source: Place, target: Place, text: string, moved: ReadonlySet<string>): string | null => {
  const from = source.file
  const to = target.file
  const sameFile = from === to
  if (!from.language || from.language !== to.language) return 'This check cannot read that kind of file.'
  if (from.before === null || to.source === null || !from.oldTokens || !to.newTokens) return 'One of the two files could not be read with certainty.'
  if (!atOuterLevel(from.oldTokens, source) || !atOuterLevel(to.newTokens, target)) return 'The block moved inside other code, where the order matters.'
  const fromPath = from.previousPath ?? from.path
  if (isTest(fromPath) !== isTest(to.path)) return 'It moved between test code and product code.'
  if (from.language === 'go') {
    if (folderOf(fromPath) !== folderOf(to.path)) return 'It moved to another Go package, where the same words can mean something else.'
    if (PLATFORM.test(fromPath) || PLATFORM.test(to.path) || [from.before, to.source].some((source) => /^\/\/\s*(?:go:build|\+build)/m.test(source))) return 'One of the files is only built on some machines.'
  }
  return declarationsDoubt(text, from.language, sameFile) ?? (sameFile ? null : sameMeaning(source, target, text, moved))
}

const IMPORT_LINE: Record<Language, RegExp> = {
  go: /^(?:import\s+)?(?:[A-Za-z]\w*\s+)?"[^"]+"$/,
  script: /^import\s+[^'"]+\s+from\s+(['"])[^'"]+\1;?$/,
}
const IMPORT_FRAME = /^(?:import \(|\))$/

// Lines that come along with a move: blank ones, and imports the other side has word for word.
const comesAlong = (file: PrFile, line: DiffLine, others: ReadonlySet<PrFile>): boolean => {
  const text = line.text.trim()
  if (text === '') return true
  if (!file.language) return false
  const folder = folderOf(file.path)
  const near = [...others].filter((other) => folderOf(other.previousPath ?? other.path) === folder)
  const same = near.some((other) => ((line.kind === 'add' ? other.before : other.source) ?? '').split('\n').some((candidate) => candidate.trim() === text))
  if (file.language === 'go' && /^package \w+$/.test(text)) return same
  if (file.language === 'go' && IMPORT_FRAME.test(text)) return true
  return IMPORT_LINE[file.language].test(text) && (line.kind === 'del' || same)
}

const declaredIn = (text: string, language: Language): string[] => {
  const tokens = tokensOf(text, language) ?? []
  const code: Code = { tokens, language, tags: false }
  return tokens.flatMap((token, index) => (token.kind === 'name' && token.inside === null && declares(code, index) !== null ? [token.text] : []))
}

export const proveMove = (keys: StepKeys, pr: PrText): Proof => {
  const pairs: { source: Place; target: Place; text: string }[] = []
  const rest: { file: PrFile; lines: DiffLine[] }[] = []
  for (const [path, wanted] of Object.entries(keys)) {
    const file = pr.get(path)
    if (!file) return doubt(`${path} is not in the diff.`)
    for (const run of runsOf(file, new Set(wanted))) {
      // A new file starts with its package and its imports, which are no part of the block.
      const cut = run.findIndex((line) => !comesAlongLoosely(file.language, line.text))
      const head = cut === -1 ? run : run.slice(0, cut)
      const lines = withoutEdges(cut === -1 ? [] : run.slice(cut))
      if (head.length > 0) rest.push({ file, lines: head })
      if (lines.length === 0) continue
      const text = textOf(lines)
      const removed = placesOfText(pr, 'del', text)
      const added = placesOfText(pr, 'add', text)
      if (removed.length === 0 || added.length === 0) return doubt(lines[0].kind === 'add' ? 'The same lines were not removed anywhere else.' : 'The same lines were not added anywhere else.')
      if (removed.length > 1 || added.length > 1) return doubt('The same lines are there more than once, so it may be a copy.')
      pairs.push({ source: removed[0], target: added[0], text })
    }
  }
  if (pairs.length === 0) return doubt('')
  const moved = new Set(pairs.flatMap(({ text, source }) => declaredIn(text, source.file.language ?? 'script')))
  for (const { source, target, text } of pairs) {
    const why = pairDoubt(source, target, text, moved)
    if (why) return doubt(why)
  }
  const others = new Set(pairs.flatMap(({ source, target }) => [source.file, target.file]))
  for (const { file, lines } of rest) if (!lines.every((line) => comesAlong(file, line, others))) return doubt('It also changes lines that did not move.')
  const { source, target } = pairs[0]
  const names = [...moved]
  const what = names.length === 0 ? 'Moved' : `Moved ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`
  return { proven: true, kind: 'move', note: source.file === target.file ? `${what} inside ${nameOf(target.file.path)}` : `${what} from ${nameOf(source.file.previousPath ?? source.file.path)} to ${nameOf(target.file.path)}` }
}

const comesAlongLoosely = (language: Language | null, line: string): boolean => {
  const text = line.trim()
  return text === '' || (language === 'go' && (/^package \w+$/.test(text) || IMPORT_FRAME.test(text))) || (language !== null && IMPORT_LINE[language].test(text))
}
