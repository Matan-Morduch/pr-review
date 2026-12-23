import type { DiffLine, Hunk, ParsedDiff } from '../lib/diff'
import { type ViewedState, viewedOf, WHOLE_FILE_KEY } from '../lib/viewed'
import { SECTION_KINDS, type Section, type SectionPlan, type SectionRange, toStepTag } from './types'

export const UNSORTED_ID = 'unsorted'

const isChange = (line: DiffLine) => line.kind !== 'ctx'

export const anchorsOf = (hunk: Hunk): number[] => {
  const anchors: number[] = new Array(hunk.lines.length)
  let next = (hunk.lines.findLast((line) => line.newNo !== null)?.newNo ?? 0) + 1
  for (let position = hunk.lines.length - 1; position >= 0; position--) {
    const line = hunk.lines[position]
    if (line.newNo !== null) next = line.newNo
    anchors[position] = next
  }
  return anchors
}

export interface PendingFile {
  path: string
  ranges: [number, number][]
}

const mergeRanges = (numbers: number[]): [number, number][] =>
  [...new Set(numbers)]
    .sort((a, b) => a - b)
    .reduce<[number, number][]>((ranges, value) => {
      const last = ranges[ranges.length - 1]
      if (last && value <= last[1] + 1) last[1] = value
      else ranges.push([value, value])
      return ranges
    }, [])

export const pendingFiles = (diffs: ReadonlyMap<string, ParsedDiff>, viewed: ViewedState): PendingFile[] => {
  const files: PendingFile[] = []
  for (const [path, diff] of diffs) {
    const seen = viewedOf(viewed, path)
    if (diff.lines.length === 0) {
      if (!seen.has(WHOLE_FILE_KEY)) files.push({ path, ranges: [] })
      continue
    }
    const anchors = diff.hunks.flatMap((hunk) => {
      const hunkAnchors = anchorsOf(hunk)
      return hunk.lines.flatMap((line, position) => (isChange(line) && !seen.has(line.key) ? [hunkAnchors[position]] : []))
    })
    if (anchors.length > 0) files.push({ path, ranges: mergeRanges(anchors) })
  }
  return files
}

const covers = (range: SectionRange, path: string, anchor: number | null) =>
  range.path === path &&
  (anchor === null || range.start === undefined || (anchor >= range.start && anchor <= (range.end ?? range.start)))

const planIndexFor = (plans: SectionPlan[], path: string, anchor: number | null) =>
  plans.findIndex((plan) => plan.kind !== 'orientation' && plan.ranges.some((range) => covers(range, path, anchor)))

function bucketOfNearestChange(assigned: (number | null)[], lines: DiffLine[], position: number): number | null {
  for (let distance = 1; distance < lines.length; distance++) {
    const before = position - distance
    const after = position + distance
    if (before >= 0 && isChange(lines[before])) return assigned[before]
    if (after < lines.length && isChange(lines[after])) return assigned[after]
  }
  return null
}

export const assignSections = (
  plans: SectionPlan[],
  diffs: ReadonlyMap<string, ParsedDiff>,
  viewed: ViewedState,
  previousKeys: Record<string, string[]> | null,
): Section[] => {
  const unsorted = plans.length
  const buckets = Array.from({ length: plans.length + 1 }, () => new Map<string, string[]>())
  const fresh = new Array<boolean>(plans.length + 1).fill(false)
  const put = (bucket: number, path: string, key: string) => {
    const keys = buckets[bucket].get(path) ?? []
    keys.push(key)
    buckets[bucket].set(path, keys)
  }
  const bucketOf = (path: string, anchor: number | null) => {
    const found = planIndexFor(plans, path, anchor)
    return found === -1 ? unsorted : found
  }

  for (const [path, diff] of diffs) {
    const seen = viewedOf(viewed, path)
    const known = previousKeys ? new Set(previousKeys[path] ?? []) : null
    if (diff.lines.length === 0) {
      if (seen.has(WHOLE_FILE_KEY)) continue
      const bucket = bucketOf(path, null)
      put(bucket, path, WHOLE_FILE_KEY)
      if (known && !known.has(WHOLE_FILE_KEY)) fresh[bucket] = true
      continue
    }
    for (const hunk of diff.hunks) {
      const anchors = anchorsOf(hunk)
      const assigned = hunk.lines.map((line, position) =>
        isChange(line) && !seen.has(line.key) ? bucketOf(path, anchors[position]) : null,
      )
      hunk.lines.forEach((line, position) => {
        const bucket = isChange(line) ? assigned[position] : bucketOfNearestChange(assigned, hunk.lines, position)
        if (bucket === null) return
        put(bucket, path, line.key)
        if (known && isChange(line) && !known.has(line.key)) fresh[bucket] = true
      })
    }
  }

  const described = [
    ...plans,
    { id: UNSORTED_ID, parent: null, calledBy: [], kind: 'code' as const, defines: [], title: 'Unsorted changes', why: 'Changed lines the order did not place.', ranges: [] },
  ]
  const idAt = (position: number) => (position === unsorted ? UNSORTED_ID : `s${position + 1}`)
  const isKept = (position: number) => buckets[position].size > 0
  const keptAncestor = (position: number): string | null => {
    const seen = new Set<number>()
    let current = position
    while (!seen.has(current)) {
      seen.add(current)
      const parent = described[current].parent
      const parentAt = parent === null ? -1 : plans.findIndex((plan) => plan.id === parent)
      if (parentAt === -1 || parentAt >= current) return null
      if (isKept(parentAt)) return idAt(parentAt)
      current = parentAt
    }
    return null
  }
  return described.flatMap((plan, position) =>
    isKept(position)
      ? [
          {
            id: idAt(position),
            parentId: keptAncestor(position),
            title: plan.title,
            why: plan.why,
            calledBy: plan.calledBy,
            kind: plan.kind,
            defines: plan.defines,
            ...(plan.context && plan.context.length > 0 ? { context: plan.context } : {}),
            ...('tag' in plan && plan.tag ? { tag: plan.tag } : {}),
            changedSinceLastCycle: fresh[position],
            keys: Object.fromEntries(buckets[position]),
          },
        ]
      : [],
  )
}

export const snapshotKeys = (diffs: ReadonlyMap<string, ParsedDiff>): Record<string, string[]> =>
  Object.fromEntries(
    [...diffs].map(([path, diff]) => [
      path,
      diff.lines.length === 0 ? [WHOLE_FILE_KEY] : diff.lines.filter(isChange).map((line) => line.key),
    ]),
  )

const pieceHeader = (hunk: Hunk, lines: DiffLine[]) => {
  if (lines[0] === hunk.lines[0]) return hunk.header
  const numberOf = (line: DiffLine | undefined) => line?.newNo ?? line?.oldNo ?? '?'
  const first = numberOf(lines[0])
  const last = numberOf(lines[lines.length - 1])
  return first === last ? `line ${first}` : `lines ${first}–${last}`
}

export const scopeDiff = (diff: ParsedDiff, keys: ReadonlySet<string>): ParsedDiff => {
  const hunks: Hunk[] = []
  for (const hunk of diff.hunks) {
    let piece: DiffLine[] = []
    let skipped: DiffLine[] = []
    let previous: Hunk | null = null
    const flush = () => {
      if (piece.length === 0) return
      const created: Hunk = { header: pieceHeader(hunk, piece), lines: piece }
      if (previous) {
        created.gapBefore = skipped
        previous.joinsNext = true
      }
      hunks.push(created)
      previous = created
      piece = []
      skipped = []
    }
    for (const line of hunk.lines) {
      if (keys.has(line.key)) {
        piece.push(line)
        continue
      }
      flush()
      skipped.push(line)
    }
    flush()
  }
  return { hunks, lines: hunks.flatMap((hunk) => hunk.lines) }
}

const JSON_BLOCK = /```json\s*([\s\S]*?)```/g

export const extractJson = (text: string): unknown => {
  const blocks = [...text.matchAll(JSON_BLOCK)]
  const candidate = blocks.length > 0 ? blocks[blocks.length - 1][1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try {
    return JSON.parse(candidate)
  } catch {
    throw new Error('Claude did not end its reply with a valid JSON block.')
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const toRange = (value: unknown): SectionRange => {
  if (!isRecord(value) || typeof value.path !== 'string') throw new Error('Claude’s answer is not a usable order: a step names no file.')
  const start = typeof value.start === 'number' ? value.start : undefined
  const end = typeof value.end === 'number' ? value.end : start
  return start === undefined ? { path: value.path } : { path: value.path, start, end }
}

const toContextRange = (value: unknown): SectionRange[] => {
  if (!isRecord(value)) return []
  const path = typeof value.path === 'string' ? value.path : typeof value.file === 'string' ? value.file : null
  if (path === null || typeof value.start !== 'number') return []
  return [{ path, start: value.start, end: typeof value.end === 'number' ? value.end : value.start }]
}

export const parsePlan = (text: string): SectionPlan[] => {
  const json = extractJson(text)
  if (!isRecord(json) || !Array.isArray(json.sections)) throw new Error('The JSON block has no "sections" list.')
  return json.sections.map((value: unknown, position) => {
    if (!isRecord(value) || !Array.isArray(value.ranges)) throw new Error(`Section ${position + 1} has no ranges.`)
    return {
      id: typeof value.id === 'string' || typeof value.id === 'number' ? String(value.id) : `p${position + 1}`,
      parent: typeof value.parent === 'string' || typeof value.parent === 'number' ? String(value.parent) : null,
      title: typeof value.title === 'string' ? value.title : `Section ${position + 1}`,
      kind: SECTION_KINDS.find((kind) => kind === value.kind) ?? 'code',
      defines: Array.isArray(value.defines) ? value.defines.filter((name): name is string => typeof name === 'string') : [],
      calledBy: Array.isArray(value.calledBy) ? value.calledBy.filter((caller): caller is string => typeof caller === 'string') : [],
      why: typeof value.what === 'string' ? value.what : typeof value.why === 'string' ? value.why : '',
      ranges: value.ranges.map(toRange),
      context: Array.isArray(value.context) ? value.context.flatMap(toContextRange) : [],
      ...(toStepTag(value.tag) ? { tag: toStepTag(value.tag) } : {}),
    }
  })
}

export const sectionProgress = (
  section: Section,
  diffs: ReadonlyMap<string, ParsedDiff>,
  viewed: ViewedState,
): { done: number; total: number } => {
  let done = 0
  let total = 0
  for (const [path, keys] of Object.entries(section.keys)) {
    const diff = diffs.get(path)
    const changes = new Set(diff?.lines.filter(isChange).map((line) => line.key) ?? [])
    const seen = viewedOf(viewed, path)
    for (const key of keys) {
      if (key !== WHOLE_FILE_KEY && !changes.has(key)) continue
      total++
      if (seen.has(key)) done++
    }
  }
  return { done, total }
}

export const depthsOf = (sections: Section[]): Map<string, number> => {
  const depths = new Map<string, number>()
  for (const section of sections) {
    const parentDepth = section.parentId ? depths.get(section.parentId) : undefined
    depths.set(section.id, parentDepth === undefined ? 0 : parentDepth + 1)
  }
  return depths
}

export const ancestorsOf = (sections: Section[], id: string): Section[] => {
  const byId = new Map(sections.map((section) => [section.id, section]))
  const chain: Section[] = []
  for (let current = byId.get(id)?.parentId; current; current = byId.get(current)?.parentId) {
    const parent = byId.get(current)
    if (!parent || chain.includes(parent)) break
    chain.unshift(parent)
  }
  return chain
}

const ALSO_CALLED_BY = /[;,.]?\s*(?:it is\s+)?also called by\s+(.+?)\.?$/i
const BACKTICKED = /`([^`]+)`/g

export const describeSection = (section: Section): { what: string; calledBy: string[] } => {
  if (section.calledBy && section.calledBy.length > 0) return { what: section.why, calledBy: section.calledBy }
  const match = ALSO_CALLED_BY.exec(section.why)
  if (!match) return { what: section.why, calledBy: [] }
  const callers = [...match[1].matchAll(BACKTICKED)].map((found) => found[1])
  if (callers.length === 0) return { what: section.why, calledBy: [] }
  return { what: `${section.why.slice(0, match.index).trim()}.`, calledBy: callers }
}

const IDENTIFIER = /^[A-Za-z_]\w{2,}$/
const QUALIFIER = /(\w*)\.$/

export interface DrillTarget {
  sectionId: string
  label: string
  isMethod: boolean
  directory: string
}

const DECLARATIONS: { pattern: RegExp; label: (match: RegExpExecArray) => string; kind: (match: RegExpExecArray) => string }[] = [
  {
    pattern: /^func\s+\(\s*(?:\w+\s+)?\*?(\w+)(?:\[[^\]]*\])?\s*\)\s*(\w+)\s*[([]/,
    label: (match) => `${match[1]}.${match[2]}`,
    kind: (match) => `method on ${match[1]}`,
  },
  { pattern: /^func\s+()(\w+)\s*[([]/, label: (match) => match[2], kind: () => 'function' },
  { pattern: /^(type|var|const)\s+()(\w+)\b/, label: (match) => match[3], kind: (match) => match[1] },
  {
    pattern: /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+()(\w+)/,
    label: (match) => match[2],
    kind: () => 'function',
  },
  { pattern: /^(?:export\s+)?(const|let|var)\s+()(\w+)\s*[=:]/, label: (match) => match[3], kind: (match) => match[1] },
  {
    pattern: /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(class|interface|type|enum)\s+()(\w+)/,
    label: (match) => match[3],
    kind: (match) => match[1],
  },
]

export interface Declaration {
  name: string
  label: string
  kind: string
  isMethod: boolean
}

export const declarationOf = (text: string): Declaration | null => {
  for (const { pattern, label, kind } of DECLARATIONS) {
    const match = pattern.exec(text)
    const name = match?.[match.length - 1]
    if (match && name && IDENTIFIER.test(name)) {
      return { name, label: label(match), kind: kind(match), isMethod: kind(match).startsWith('method on ') }
    }
  }
  return null
}

export const narrowTargets = (targets: DrillTarget[], qualifier: string | undefined): DrillTarget[] => {
  const orAll = (subset: DrillTarget[]) => (subset.length > 0 ? subset : targets)
  if (qualifier === undefined) return orAll(targets.filter((target) => !target.isMethod))
  const fromThatPackage = targets.filter((target) => !target.isMethod && target.directory === qualifier)
  return fromThatPackage.length > 0 ? fromThatPackage : orAll(targets.filter((target) => target.isMethod))
}

const MAX_CONTEXT_LINES = 400
const SOURCE_KEY = 'src:'

export const sourceKey = (newNo: number): string => `${SOURCE_KEY}${newNo}`
export const isSourceKey = (key: string): boolean => key.startsWith(SOURCE_KEY)

export const contextNumbersOf = (section: Section): Map<string, Set<number>> => {
  const numbers = new Map<string, Set<number>>()
  for (const range of section.context ?? []) {
    if (range.start === undefined) continue
    const end = Math.min(Math.max(range.start, range.end ?? range.start), range.start + MAX_CONTEXT_LINES - 1)
    const ofPath = numbers.get(range.path) ?? new Set<number>()
    for (let newNo = range.start; newNo <= end; newNo++) ofPath.add(newNo)
    numbers.set(range.path, ofPath)
  }
  return numbers
}

export const againKeysOf = (section: Section, diffs: ReadonlyMap<string, ParsedDiff>): Record<string, string[]> => {
  const again: Record<string, string[]> = {}
  for (const [path, numbers] of contextNumbersOf(section)) {
    const own = new Set(section.keys[path] ?? [])
    const keys = (diffs.get(path)?.lines ?? [])
      .filter((line) => line.kind !== 'del' && line.newNo !== null && numbers.has(line.newNo) && !own.has(line.key))
      .map((line) => line.key)
    if (keys.length > 0) again[path] = keys
  }
  return again
}

export const stepShowing = (
  sections: Section[],
  diffs: ReadonlyMap<string, ParsedDiff>,
  path: string,
  newNo: number,
): { sectionId: string; key: string } | null => {
  const inDiff = diffs.get(path)?.lines.find((line) => line.kind !== 'del' && line.newNo === newNo)
  const owner = inDiff ? sections.find((section) => section.keys[path]?.includes(inDiff.key)) : undefined
  if (owner && inDiff) return { sectionId: owner.id, key: inDiff.key }
  const showing = sections.find((section) => contextNumbersOf(section).get(path)?.has(newNo))
  return showing ? { sectionId: showing.id, key: inDiff?.key ?? sourceKey(newNo) } : null
}

const lineOwners = (sections: Section[], diffs: ReadonlyMap<string, ParsedDiff>): Map<string, string> => {
  const owner = new Map<string, string>()
  const claim = (section: Section, keysByPath: Record<string, string[]>) => {
    for (const [path, keys] of Object.entries(keysByPath)) {
      for (const key of keys) if (!owner.has(`${path}|${key}`)) owner.set(`${path}|${key}`, section.id)
    }
  }
  sections.filter((section) => section.kind === 'orientation').forEach((section) => claim(section, section.previewKeys ?? {}))
  sections.forEach((section) => claim(section, section.keys))
  sections.forEach((section) => claim(section, againKeysOf(section, diffs)))
  return owner
}

export type UseMode = 'method' | 'plain' | 'any'

export interface SymbolUse {
  sectionId: string
  path: string
  lineKey: string
  lineNo: number | null
  text: string
  isTest: boolean
}

const TEST_FILE = /(_test\.go|\.(test|spec|cytest)\.[cm]?[jt]sx?|(^|\/)__tests__\/)/
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/

export const isTestPath = (path: string): boolean => TEST_FILE.test(path)

export const useModeOf = (targets: DrillTarget[], qualifier: string | undefined): UseMode => {
  const narrowed = narrowTargets(targets, qualifier)
  if (narrowed.length === 0) return 'any'
  if (narrowed.every((target) => target.isMethod)) return 'method'
  return narrowed.some((target) => target.isMethod) ? 'any' : 'plain'
}

const GO_IMPORT_ALIAS = /^\s*(?:import\s+)?(\w+)\s+"([^"]+)"\s*$/

const importAliasesOf = (path: string, diff: ParsedDiff): ReadonlyMap<string, string> => {
  const aliases = new Map<string, string>()
  if (!path.endsWith('.go')) return aliases
  for (const line of diff.lines) {
    const alias = line.kind === 'del' ? null : GO_IMPORT_ALIAS.exec(line.text)
    if (alias) aliases.set(alias[1], alias[2].slice(alias[2].lastIndexOf('/') + 1))
  }
  return aliases
}

const usedAs = (text: string, name: string, mode: UseMode, packages: ReadonlySet<string>, aliases: ReadonlyMap<string, string>): boolean => {
  for (const match of text.matchAll(new RegExp(`\\b${name}\\b`, 'g'))) {
    const qualifier = QUALIFIER.exec(text.slice(0, match.index))
    const isPlain = qualifier === null || packages.has(qualifier[1]) || packages.has(aliases.get(qualifier[1]) ?? '')
    if (mode === 'any' || (mode === 'plain') === isPlain) return true
  }
  return false
}

export const findUses = (
  name: string,
  mode: UseMode,
  sections: Section[],
  diffs: ReadonlyMap<string, ParsedDiff>,
  targets: DrillTarget[] = [],
): SymbolUse[] => {
  if (!IDENTIFIER.test(name)) return []
  const owner = lineOwners(sections, diffs)
  const order = new Map(sections.map((section, position) => [section.id, position]))
  const packages = new Set(targets.filter((target) => !target.isMethod).map((target) => target.directory))
  const uses: SymbolUse[] = []
  for (const [path, diff] of diffs) {
    const aliases = importAliasesOf(path, diff)
    for (const line of diff.lines) {
      if (line.kind === 'del' || COMMENT_LINE.test(line.text)) continue
      const sectionId = owner.get(`${path}|${line.key}`)
      if (!sectionId || declarationOf(line.text)?.name === name) continue
      if (!usedAs(line.text, name, mode, packages, aliases)) continue
      uses.push({ sectionId, path, lineKey: line.key, lineNo: line.newNo, text: line.text.trim(), isTest: isTestPath(path) })
    }
  }
  const rank = (use: SymbolUse) => order.get(use.sectionId) ?? 0
  return uses.sort((a, b) => Number(a.isTest) - Number(b.isTest) || rank(a) - rank(b) || (a.lineNo ?? 0) - (b.lineNo ?? 0))
}

export const declarationIndex = (
  sections: Section[],
  diffs: ReadonlyMap<string, ParsedDiff>,
): Map<string, DrillTarget[]> => {
  const owner = lineOwners(sections, diffs)

  const index = new Map<string, DrillTarget[]>()
  for (const [path, diff] of diffs) {
    const file = path.slice(path.lastIndexOf('/') + 1)
    const directory = path.split('/').slice(-2, -1)[0] ?? ''
    for (const line of diff.lines) {
      if (line.kind === 'del') continue
      const sectionId = owner.get(`${path}|${line.key}`)
      const declared = sectionId ? declarationOf(line.text) : null
      if (!sectionId || !declared) continue
      const targets = index.get(declared.name) ?? []
      if (targets.some((target) => target.sectionId === sectionId && target.isMethod === declared.isMethod)) continue
      targets.push({
        sectionId,
        label: `${declared.kind} · ${file}:${line.newNo}`,
        isMethod: declared.isMethod,
        directory,
      })
      index.set(declared.name, targets)
    }
  }
  return index
}

const TAG = /(<[^>]+>)/

export const symbolPattern = (names: string[]): RegExp | null =>
  names.length === 0 ? null : new RegExp(`\\b(${names.filter((name) => IDENTIFIER.test(name)).join('|')})\\b`, 'g')

export const linkSymbols = (html: string, pattern: RegExp): string => {
  let insideMemberName = false
  let textBefore = ''
  return html
    .split(TAG)
    .map((part) => {
      if (part.startsWith('<')) {
        insideMemberName = part.includes('data-nolink')
        return part
      }
      const before = textBefore
      textBefore += part
      return insideMemberName
        ? part
        : part.replace(pattern, (name: string, _group: string, offset: number, whole: string) => {
            if (whole[offset - 1] === '&') return name
            const qualifier = QUALIFIER.exec(before + whole.slice(0, offset))
            const dot = qualifier ? ` data-q="${qualifier[1]}"` : ''
            return `<span class="drill" data-sym="${name}"${dot} title="⌘-click to open its review step">${name}</span>`
          })
    })
    .join('')
}

export const shownKeysOf = (section: Section): Record<string, string[]> =>
  section.kind === 'orientation' ? (section.previewKeys ?? {}) : section.keys

export const typeStepFor = (section: Section): Section | null => (section.kind === 'approval' ? section : null)
