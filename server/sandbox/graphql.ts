// A tiny GraphQL reader: enough of the language for the queries this app sends, run against plain objects.
export interface Field {
  kind: 'field'
  alias: string
  name: string
  args: Record<string, unknown>
  fields: Selection[] | null
}
interface Spread {
  kind: 'spread'
  name: string
}
interface Inline {
  kind: 'inline'
  fields: Selection[]
}
export type Selection = Field | Spread | Inline

export interface Parsed {
  operation: 'query' | 'mutation'
  fields: Selection[]
  fragments: Record<string, Selection[]>
}

const TOKEN = /\s*(?:,|#[^\n]*\n)*\s*("(?:[^"\\]|\\.)*"|\.\.\.|[A-Za-z_$][A-Za-z0-9_]*|-?\d+(?:\.\d+)?|[{}()[\]:!=@|])/y

const tokensOf = (text: string): string[] => {
  const tokens: string[] = []
  TOKEN.lastIndex = 0
  let at = 0
  while (at < text.length) {
    TOKEN.lastIndex = at
    const match = TOKEN.exec(text)
    if (!match) {
      if (text.slice(at).trim() === '') break
      throw new Error(`Cannot read the query near: ${text.slice(at, at + 40)}`)
    }
    tokens.push(match[1])
    at = TOKEN.lastIndex
  }
  return tokens
}

export const parseQuery = (text: string, variables: Record<string, unknown> = {}): Parsed => {
  const tokens = tokensOf(text)
  let at = 0
  const peek = () => tokens[at]
  const take = (wanted?: string) => {
    const token = tokens[at++]
    if (token === undefined || (wanted !== undefined && token !== wanted)) throw new Error(`Expected ${wanted ?? 'more'} but found ${token ?? 'the end'}`)
    return token
  }
  const value = (): unknown => {
    const token = take()
    if (token.startsWith('"')) return JSON.parse(token)
    if (token.startsWith('$')) return variables[token.slice(1)]
    if (token === '[') {
      const list: unknown[] = []
      while (peek() !== ']') list.push(value())
      take(']')
      return list
    }
    if (token === '{') {
      const object: Record<string, unknown> = {}
      while (peek() !== '}') {
        const key = take()
        take(':')
        object[key] = value()
      }
      take('}')
      return object
    }
    if (token === 'true' || token === 'false') return token === 'true'
    if (token === 'null') return null
    return /^-?\d/.test(token) ? Number(token) : token
  }
  const args = (): Record<string, unknown> => {
    const found: Record<string, unknown> = {}
    if (peek() !== '(') return found
    take('(')
    while (peek() !== ')') {
      const key = take()
      take(':')
      found[key] = value()
    }
    take(')')
    return found
  }
  const selections = (): Selection[] => {
    const found: Selection[] = []
    take('{')
    while (peek() !== '}') {
      if (peek() === '...') {
        take()
        if (peek() === 'on') {
          take()
          take()
          found.push({ kind: 'inline', fields: selections() })
        } else found.push({ kind: 'spread', name: take() })
        continue
      }
      const first = take()
      const alias = first
      let name = first
      if (peek() === ':') {
        take(':')
        name = take()
      }
      const given = args()
      found.push({ kind: 'field', alias, name, args: given, fields: peek() === '{' ? selections() : null })
    }
    take('}')
    return found
  }
  const parsed: Parsed = { operation: 'query', fields: [], fragments: {} }
  while (at < tokens.length) {
    if (peek() === 'fragment') {
      take()
      const name = take()
      take('on')
      take()
      parsed.fragments[name] = selections()
      continue
    }
    if (peek() === 'query' || peek() === 'mutation') {
      parsed.operation = take() as Parsed['operation']
      while (peek() !== '{' && peek() !== '(') take()
      if (peek() === '(') while (take() !== ')');
    }
    parsed.fields = selections()
  }
  return parsed
}

type Resolver = (args: Record<string, unknown>) => unknown
export type Node = { [name: string]: string | number | boolean | null | undefined | object | Resolver }

export const execute = (fields: Selection[], source: unknown, fragments: Record<string, Selection[]>): unknown => {
  if (source === null || source === undefined) return null
  if (Array.isArray(source)) return source.map((entry) => execute(fields, entry, fragments))
  const node = source as Node
  const result: Record<string, unknown> = {}
  for (const selection of fields) {
    if (selection.kind !== 'field') {
      Object.assign(result, execute(selection.kind === 'inline' ? selection.fields : (fragments[selection.name] ?? []), node, fragments))
      continue
    }
    const held = node[selection.name]
    const found = typeof held === 'function' ? (held as Resolver)(selection.args) : held
    result[selection.alias] = selection.fields ? execute(selection.fields, found, fragments) : (found ?? null)
  }
  return result
}
