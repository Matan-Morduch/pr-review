import { closingOf, type Language, type Token } from './tokens'

export type Scope = 'local' | 'shared'

export interface Code {
  tokens: readonly Token[]
  language: Language
  tags: boolean
}

const skip = (tokens: readonly Token[], from: number, step: 1 | -1): number => {
  let index = from + step
  while (tokens[index]?.kind === 'comment') index += step
  return index
}
export const prevOf = ({ tokens }: Code, index: number): number => skip(tokens, index, -1)
export const nextOf = ({ tokens }: Code, index: number): number => skip(tokens, index, 1)
const textAt = ({ tokens }: Code, index: number): string => tokens[index]?.text ?? ''
const openerOf = ({ tokens }: Code, close: number): number => {
  for (let index = close - 1; index >= 0; index--) if (tokens[index].inside === tokens[close].inside && /^[([{]$/.test(tokens[index].text)) return index
  return -1
}
const startsLine = ({ tokens }: Code, index: number): boolean => index === 0 || tokens[index - 1].endLine < tokens[index].line

/* ---------- Go ---------- */

const isMethodName = (code: Code, index: number): boolean => {
  const before = prevOf(code, index)
  if (textAt(code, before) !== ')') return false
  return textAt(code, prevOf(code, openerOf(code, before))) === 'func'
}

const goSignature = (code: Code, open: number): boolean => {
  const name = prevOf(code, open)
  return textAt(code, name) === 'func' || (code.tokens[name]?.kind === 'name' && (textAt(code, prevOf(code, name)) === 'func' || isMethodName(code, name)))
}

const shortDeclares = (code: Code, index: number): boolean => {
  let at = nextOf(code, index)
  while (textAt(code, at) === ',' && code.tokens[nextOf(code, at)]?.kind === 'name') at = nextOf(code, nextOf(code, at))
  return textAt(code, at) === ':' && textAt(code, at + 1) === '=' && !code.tokens[at + 1].spaced
}

const goDeclares = (code: Code, index: number): Scope | null => {
  const { tokens } = code
  const before = textAt(code, prevOf(code, index))
  const { inside } = tokens[index]
  const scope = (around: number | null): Scope => (around === null ? 'shared' : 'local')
  if (before === 'func') return 'shared'
  if (before === '.') return null
  if (isMethodName(code, index)) return 'shared'
  if (before === 'type' || before === 'var' || before === 'const') return scope(inside)
  if (shortDeclares(code, index)) return 'local'
  if (inside === null) return null
  const opener = textAt(code, prevOf(code, inside))
  if (tokens[inside].text === '{' && opener === 'interface') return startsLine(code, index) && textAt(code, nextOf(code, index)) === '(' ? 'shared' : null
  if (tokens[inside].text !== '(') return null
  if (opener === 'type' || opener === 'var' || opener === 'const') return startsLine(code, index) ? scope(tokens[inside].inside) : null
  const next = nextOf(code, index)
  const typed = tokens[next]?.kind === 'name' || tokens[next]?.kind === 'keyword' || textAt(code, next) === '*' || (textAt(code, next) === '[' && textAt(code, nextOf(code, next)) === ']')
  return goSignature(code, inside) && (before === '(' || before === ',') && typed ? 'local' : null
}

/* ---------- TypeScript and JavaScript ---------- */

const DECLARES = new Set(['const', 'let', 'var', 'function', 'class', 'interface', 'type', 'enum'])
const BEFORE_DECLARES = new Set(['default', 'declare', 'abstract', 'async'])

const isArrow = (code: Code, index: number) => textAt(code, index) === '=' && textAt(code, index + 1) === '>'

const scriptSignature = (code: Code, open: number): boolean => {
  const before = prevOf(code, open)
  if (textAt(code, before) === 'function' || (code.tokens[before]?.kind === 'name' && textAt(code, prevOf(code, before)) === 'function')) return true
  return isArrow(code, nextOf(code, closingOf(code.tokens, open)))
}

const scriptDeclares = (code: Code, index: number): Scope | null => {
  const { tokens } = code
  const at = prevOf(code, index)
  const before = textAt(code, at)
  if (before === '.') return null
  if (tokens[at]?.kind === 'keyword' && DECLARES.has(before)) {
    let outer = prevOf(code, at)
    while (BEFORE_DECLARES.has(textAt(code, outer))) outer = prevOf(code, outer)
    return textAt(code, outer) === 'export' ? 'shared' : 'local'
  }
  if (isArrow(code, nextOf(code, index))) return 'local'
  const { inside } = tokens[index]
  if (inside === null || tokens[inside].text !== '(' || (before !== '(' && before !== ',')) return null
  return /^[:,)=?]$/.test(textAt(code, nextOf(code, index))) && scriptSignature(code, inside) ? 'local' : null
}

export const declares = (code: Code, index: number): Scope | null => (code.language === 'go' ? goDeclares(code, index) : scriptDeclares(code, index))

/* ---------- places where a name means more than itself ---------- */

const isModuleList = (code: Code, open: number): boolean => {
  const before = prevOf(code, open)
  const words = [textAt(code, before), textAt(code, prevOf(code, before)), textAt(code, prevOf(code, prevOf(code, before)))]
  return words[0] === 'import' || words[0] === 'export' || (words[0] === 'type' && (words[1] === 'import' || words[1] === 'export')) || (words[0] === ',' && words[2] === 'import')
}
const isExportList = (code: Code, open: number): boolean => isModuleList(code, open) && [textAt(code, prevOf(code, open)), textAt(code, prevOf(code, prevOf(code, open)))].includes('export')

const isMemberBody = (code: Code, open: number): boolean => {
  const { tokens } = code
  for (let index = prevOf(code, open); index >= 0; index = prevOf(code, index)) {
    const token = tokens[index]
    if (token.inside !== tokens[open].inside) continue
    if (token.text === ';' || token.text === '}' || token.text === '{') return false
    if (token.kind === 'keyword' && ['class', 'interface', 'enum'].includes(token.text)) return true
    if (token.kind === 'keyword' && ['const', 'let', 'var', 'function', 'return', 'if', 'for', 'while'].includes(token.text)) return false
  }
  return false
}

const TEXT_MARK = /^[.,!?:;&%-]$/
// Words between two tags are shown to a person. They look like names but are not.
const isShownText = (code: Code, index: number): boolean => {
  const { tokens } = code
  const reaches = (step: 1 | -1, ends: string[]) => {
    for (let at = index + step; tokens[at]; at += step) {
      if (ends.includes(tokens[at].text)) return true
      if (tokens[at].kind === 'mark' && !TEXT_MARK.test(tokens[at].text)) return false
      if (tokens[at].kind === 'string') return false
    }
    return false
  }
  return reaches(-1, ['>', '}']) && reaches(1, ['<', '{'])
}

const scriptDoubt = (code: Code, index: number): string | null => {
  const { tokens } = code
  const before = prevOf(code, index)
  const next = nextOf(code, index)
  const declared = declares(code, index) !== null
  if (textAt(code, before) === '.' && !(textAt(code, before - 1) === '.' && textAt(code, before - 2) === '.')) return 'it is read as a property, which may be data'
  if (code.tags && !declared && !['extends', 'implements'].includes(textAt(code, before)) && isShownText(code, index)) return 'it may be text a person sees'
  if (code.tags && textAt(code, next) === '=' && textAt(code, next + 1) !== '=' && !isArrow(code, next) && (['name', 'string'].includes(tokens[before]?.kind ?? '') || textAt(code, before) === '}')) return 'it may be an attribute of a tag'
  const open = tokens[index].inside
  if (open === null || tokens[open].text !== '{' || isModuleList(code, open)) return null
  if (declared) return null
  if (isMemberBody(code, open)) return tokens[before]?.text === 'extends' || textAt(code, before) === ':' ? null : 'it is a member of a type'
  if (textAt(code, next) === ':' && textAt(code, before) !== 'case') return 'it is a key of an object, which may be data'
  if (textAt(code, next) === '?' && textAt(code, next + 1) === ':') return 'it is a key of an object, which may be data'
  if (/^[{,]$/.test(textAt(code, before)) && /^[,}]$/.test(textAt(code, next))) return 'it is a key of an object, which may be data'
  if (textAt(code, next) === '(' && /^[{,]$/.test(textAt(code, before)) && textAt(code, nextOf(code, closingOf(tokens, next))) === '{') return 'it is a key of an object, which may be data'
  return null
}

const goDoubt = (code: Code, index: number, local: boolean): string | null => {
  const { tokens } = code
  const before = prevOf(code, index)
  const next = nextOf(code, index)
  if (local && textAt(code, before) === '.') return 'it is also a member of something'
  const open = tokens[index].inside
  if (open === null || tokens[open].text !== '{') return null
  if (textAt(code, prevOf(code, open)) === 'struct') return tokens[before]?.kind !== 'mark' && tokens[before]?.line === tokens[index].line ? null : /^[*\].]$/.test(textAt(code, before)) && !startsLine(code, index) ? null : 'it is a field, which may be data'
  if (textAt(code, next) === ':' && textAt(code, next + 1) !== '=' && textAt(code, before) !== 'case') return 'it is a field, which may be data'
  return null
}

export const doubtAt = (code: Code, index: number, local: boolean): string | null => (code.language === 'go' ? goDoubt(code, index, local) : scriptDoubt(code, index))

export const isExportedAt = (code: Code, index: number): boolean => {
  const { inside } = code.tokens[index]
  return code.language === 'script' && ((inside !== null && isExportList(code, inside)) || (textAt(code, prevOf(code, index)) === 'default' && textAt(code, prevOf(code, prevOf(code, index))) === 'export'))
}

export const namesIn = (tokens: readonly Token[]): ReadonlySet<string> => new Set(tokens.filter((token) => token.kind === 'name').map((token) => token.text))
export const placesOf = (tokens: readonly Token[], name: string): number[] => tokens.flatMap((token, index) => (token.kind === 'name' && token.text === name ? [index] : []))
