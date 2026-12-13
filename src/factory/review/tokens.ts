export type Language = 'go' | 'script'

export interface Token {
  kind: 'name' | 'keyword' | 'number' | 'string' | 'comment' | 'mark'
  text: string
  line: number
  endLine: number
  spaced: boolean
  /** The closest open bracket around this token, as an index into the token list. */
  inside: number | null
}

const SCRIPTS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'])
const extensionOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()

export const languageOf = (path: string): Language | null => (extensionOf(path) === 'go' ? 'go' : SCRIPTS.has(extensionOf(path)) ? 'script' : null)
export const mayHoldTags = (path: string): boolean => ['tsx', 'jsx', 'js'].includes(extensionOf(path))

const KEYWORDS: Record<Language, ReadonlySet<string>> = {
  go: new Set('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota'.split(' ')),
  script: new Set(
    'abstract any as asserts async await boolean break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let module namespace never new null number object of out override private protected public readonly require return satisfies set static string super switch symbol this throw true try type typeof undefined unique unknown using var void while with yield'.split(' '),
  ),
}

const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
const NAME_START = /[\p{L}_$]/u
const NAME_PART = /[\p{L}\p{N}_$]/u
const NUMBER = /(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z]*/y
// After one of these a slash starts a regular expression, not a division.
const REGEX_AFTER = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '~', '^', '>', 'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await'])

/** Null when the text cannot be read with certainty: an open string, an unmatched bracket, an unknown character. */
export const tokensOf = (source: string, language: Language): Token[] | null => {
  const tokens: Token[] = []
  const brackets: number[] = []
  const templates: number[] = []
  let at = 0
  let line = 1
  let spaced = false

  const add = (kind: Token['kind'], text: string) => {
    const startLine = line
    line += text.split('\n').length - 1
    tokens.push({ kind, text, line: startLine, endLine: line, spaced, inside: brackets.at(-1) ?? null })
    at += text.length
    spaced = false
  }
  const quoted = (quote: string): string | null => {
    for (let end = at + 1; end < source.length; end++) {
      if (source[end] === '\\') end++
      else if (source[end] === quote) return source.slice(at, end + 1)
      else if (source[end] === '\n') return null
    }
    return null
  }
  // The text of a template up to its end or to the next ${, whose code is read as code.
  const template = (): string | null => {
    for (let end = at + 1; end < source.length; end++) {
      if (source[end] === '\\') end++
      else if (source[end] === '`') return source.slice(at, end + 1)
      else if (source[end] === '$' && source[end + 1] === '{') return source.slice(at, end + 2)
    }
    return null
  }
  const addTemplate = (): boolean => {
    const text = template()
    if (text === null) return false
    add('string', text)
    if (text.endsWith('${')) {
      brackets.push(tokens.length - 1)
      templates.push(tokens.length - 1)
    }
    return true
  }
  const regex = (): string | null => {
    let inClass = false
    for (let end = at + 1; end < source.length && source[end] !== '\n'; end++) {
      if (source[end] === '\\') end++
      else if (source[end] === '[') inClass = true
      else if (source[end] === ']') inClass = false
      else if (source[end] === '/' && !inClass) return source.slice(at, end + 1)
    }
    return null
  }

  while (at < source.length) {
    const char = source[at]
    if (/\s/.test(char)) {
      if (char === '\n') line++
      spaced = true
      at++
      continue
    }
    const two = source.slice(at, at + 2)
    if (two === '//') {
      const end = source.indexOf('\n', at)
      add('comment', source.slice(at, end === -1 ? source.length : end).trimEnd())
      continue
    }
    if (two === '/*') {
      const end = source.indexOf('*/', at + 2)
      if (end === -1) return null
      add('comment', source.slice(at, end + 2))
      continue
    }
    if (char === '"' || char === "'") {
      // An apostrophe right after a letter is text between tags, such as don't: what follows cannot be trusted.
      if (char === "'" && at > 0 && NAME_PART.test(source[at - 1])) return null
      const text = quoted(char)
      if (text === null) return null
      add('string', text)
      continue
    }
    if (char === '`') {
      if (language === 'go') {
        const end = source.indexOf('`', at + 1)
        if (end === -1) return null
        add('string', source.slice(at, end + 1))
      } else if (!addTemplate()) return null
      continue
    }
    if (NAME_START.test(char)) {
      let end = at + 1
      while (end < source.length && NAME_PART.test(source[end])) end++
      const text = source.slice(at, end)
      add(KEYWORDS[language].has(text) ? 'keyword' : 'name', text)
      continue
    }
    if (/\d/.test(char)) {
      NUMBER.lastIndex = at
      const found = NUMBER.exec(source)
      if (!found) return null
      add('number', found[0])
      continue
    }
    if (language === 'script' && char === '/') {
      const before = tokens.findLast((token) => token.kind !== 'comment')
      if (!before || (before.text !== '<' && REGEX_AFTER.has(before.text))) {
        const text = regex()
        if (text === null) return null
        add('string', text)
        continue
      }
    }
    if (char in OPEN) {
      add('mark', char)
      brackets.push(tokens.length - 1)
      continue
    }
    if (char === ')' || char === ']' || char === '}') {
      const open = brackets.pop()
      if (open === undefined) return null
      if (templates.at(-1) === open) {
        if (char !== '}') return null
        templates.pop()
        if (!addTemplate()) return null
        continue
      }
      if (OPEN[tokens[open].text] !== char) return null
      add('mark', char)
      continue
    }
    if (!/[-+*/%&|^<>=!:;,.?~@#\\]/.test(char)) return null
    add('mark', char)
  }
  return brackets.length === 0 ? tokens : null
}

export const closingOf = (tokens: readonly Token[], open: number): number => {
  for (let index = open + 1; index < tokens.length; index++) if (tokens[index].inside === tokens[open].inside && /^[)\]}]$/.test(tokens[index].text)) return index
  return tokens.length
}
