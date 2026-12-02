export type LineKind = 'add' | 'del' | 'ctx'

export interface DiffLine {
  idx: number
  kind: LineKind
  text: string
  oldNo: number | null
  newNo: number | null
  key: string
}

export interface Hunk {
  header: string
  lines: DiffLine[]
  gapBefore?: DiffLine[]
  joinsNext?: boolean
}

export interface ParsedDiff {
  hunks: Hunk[]
  lines: DiffLine[]
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

const KIND_BY_SIGN: Record<string, LineKind> = { '+': 'add', '-': 'del', ' ': 'ctx' }

const hash = (value: string): string => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

const signature = (line: DiffLine | undefined) => (line ? `${line.kind}:${line.text}` : '')

const assignKeys = (hunks: Hunk[]) => {
  const seen = new Map<string, number>()
  for (const hunk of hunks) {
    hunk.lines.forEach((line, position) => {
      const identity = hash(
        [signature(line), signature(hunk.lines[position - 1]), signature(hunk.lines[position + 1])].join('\u0000'),
      )
      const occurrence = seen.get(identity) ?? 0
      seen.set(identity, occurrence + 1)
      line.key = `${identity}.${occurrence}`
    })
  }
}

export const parsePatch = (patch: string): ParsedDiff => {
  const hunks: Hunk[] = []
  const lines: DiffLine[] = []
  let oldNo = 0
  let newNo = 0
  for (const raw of patch.split('\n')) {
    const header = HUNK_HEADER.exec(raw)
    if (header) {
      oldNo = Number(header[1])
      newNo = Number(header[2])
      hunks.push({ header: raw, lines: [] })
      continue
    }
    const hunk = hunks[hunks.length - 1]
    const kind = KIND_BY_SIGN[raw[0]]
    if (!hunk || !kind) continue
    const line: DiffLine = {
      idx: lines.length,
      kind,
      text: raw.slice(1),
      oldNo: kind === 'add' ? null : oldNo,
      newNo: kind === 'del' ? null : newNo,
      key: '',
    }
    if (kind !== 'add') oldNo++
    if (kind !== 'del') newNo++
    hunk.lines.push(line)
    lines.push(line)
  }
  assignKeys(hunks)
  return { hunks, lines }
}
