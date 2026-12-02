import type { DrillTarget } from './sections'

const METHOD_LABEL = /^method on (\w+) ·/

export const receiverOf = (target: DrillTarget): string | null => METHOD_LABEL.exec(target.label)?.[1] ?? null

const bareType = (text: string): string | null => {
  const cleaned = text
    .trim()
    .replace(/^\.\.\./, '')
    .replace(/^(?:\*|\[\w*\]|&)+/, '')
    .replace(/\[[^\]]*\]$/, '')
  return /^(?:\w+\.)?(\w+)$/.exec(cleaned)?.[1] ?? null
}

const closingParen = (text: string, open: number): number => {
  let depth = 0
  for (let position = open; position < text.length; position += 1) {
    if (text[position] === '(') depth += 1
    if (text[position] === ')') depth -= 1
    if (depth === 0) return position
  }
  return -1
}

const splitTopLevel = (text: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of text) {
    if ('([{'.includes(char)) depth += 1
    if (')]}'.includes(char)) depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else current += char
  }
  return current.trim() ? [...parts, current] : parts
}

export const goReturnTypes = (signature: string): (string | null)[] => {
  const header = /^func\s+(?:\([^)]*\)\s*)?\w+(?:\[[^\]]*\])?\s*\(/.exec(signature)
  if (!header) return []
  const paramsEnd = closingParen(signature, header[0].length - 1)
  if (paramsEnd === -1) return []
  const rest = signature
    .slice(paramsEnd + 1)
    .replace(/\{\s*$/, '')
    .trim()
  if (!rest) return []
  if (!rest.startsWith('(')) return [bareType(rest)]
  const end = closingParen(rest, 0)
  return splitTopLevel(rest.slice(1, end === -1 ? undefined : end)).map((part) => bareType(part.trim().split(/\s+/).pop() ?? ''))
}

export interface TypeFacts {
  returnsOf: (functionName: string) => (string | null)[] | null
  isType: (name: string) => boolean
}

const escaped = (name: string) => name.replace(/[^\w]/g, '')

const typeFromValue = (value: string, position: number, facts: TypeFacts): string | null => {
  const text = value.trim()
  const literal = /^&?((?:\w+\.)?\w+)(?:\[[^\]]*\])?\{/.exec(text)
  if (literal) return bareType(literal[1])
  const made = /^(?:make|new)\(\s*([^,)]+)/.exec(text)
  if (made) return bareType(made[1])
  const call = /^(?:\w+\.)?(\w+)(?:\[[^\]]*\])?\(/.exec(text)
  if (!call) return null
  if (facts.isType(call[1])) return call[1]
  return facts.returnsOf(call[1])?.[position] ?? null
}

const typeFromLine = (line: string, name: string, facts: TypeFacts): string | null | undefined => {
  const text = line.trim()
  const declared = new RegExp(`^var\\s+${name}\\s+([^=]+?)\\s*(?:=|$)`).exec(text)
  if (declared) return bareType(declared[1])
  const assigned = /^(?:var\s+)?([\w\s,]+?)\s*:?=\s*(.+)$/.exec(text)
  if (assigned && !/^(if|for|switch|return)\b/.test(text)) {
    const position = assigned[1].split(',').map((part) => part.trim()).indexOf(name)
    if (position !== -1) return typeFromValue(assigned[2], position, facts)
  }
  const guarded = new RegExp(`^(?:if|switch)\\s+([\\w\\s,]*\\b${name}\\b[\\w\\s,]*?)\\s*:=\\s*(.+?);`).exec(text)
  if (guarded) {
    const position = guarded[1].split(',').map((part) => part.trim()).indexOf(name)
    return typeFromValue(guarded[2], position, facts)
  }
  if (/^func\b/.test(text)) {
    const groups = [...text.matchAll(/\(([^()]*)\)/g)].map((match) => match[1])
    for (const group of groups) {
      const parts = splitTopLevel(group).map((part) => part.trim())
      const at = parts.findIndex((part) => new RegExp(`^${name}(\\s|$)`).test(part))
      if (at === -1) continue
      const typed = parts.slice(at).find((part) => /\s/.test(part))
      return typed ? bareType(typed.split(/\s+/).slice(1).join(' ')) : null
    }
    return null
  }
  return undefined
}

export const receiverTypeOf = (variable: string | undefined, linesAbove: string[], facts: TypeFacts): string | null => {
  const name = escaped(variable ?? '')
  if (!name) return null
  for (let position = linesAbove.length - 1; position >= 0; position -= 1) {
    const found = typeFromLine(linesAbove[position], name, facts)
    if (found !== undefined) return found
  }
  return null
}

export const narrowByReceiver = (targets: DrillTarget[], receiver: string | null): DrillTarget[] => {
  if (receiver === null) return targets
  const matching = targets.filter((target) => receiverOf(target) === receiver)
  return matching.length > 0 ? matching : targets
}
