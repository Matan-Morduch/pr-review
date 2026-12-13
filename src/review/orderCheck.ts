import type { ParsedDiff } from '../lib/diff'
import { type ViewedState, viewedOf, WHOLE_FILE_KEY } from '../lib/viewed'
import type { PrContext } from './prompts'
import { anchorsOf, extractJson, isTestPath, type PendingFile, UNSORTED_ID } from './sections'
import { type OrderEntry, SECTION_KINDS, type Section, type SectionPlan, type SectionRange, toStepTag } from './types'

export type OrderMode = { kind: 'repair'; findings: string[]; first?: SectionPlan[] } | { kind: 'place' }
export type CheckedOrderEntry = OrderEntry & {
  repairFindings?: string[]
  first?: SectionPlan[]
  appliedBy?: 'server'
  findings?: string[]
  mode?: 'repair' | 'place'
  placedByApp?: number
  stepsBefore?: number
  findingsBefore?: number
  kept?: 'first'
}

export const repairOvershot = (entry: CheckedOrderEntry): boolean =>
  entry.mode === 'repair' &&
  entry.kept !== 'first' &&
  entry.sections !== undefined &&
  entry.stepsBefore !== undefined &&
  Math.abs(entry.sections - entry.stepsBefore) > Math.max(1, entry.findingsBefore ?? 1)

const MODES_KEY = 'pr-review.order-modes'
const MAX_MODES = 8

const readModes = (): Record<string, OrderMode> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(MODES_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Record<string, OrderMode>) : {}
  } catch {
    return {}
  }
}

export const rememberOrderMode = (runId: string, mode: OrderMode) => {
  try {
    const kept = Object.entries(readModes()).slice(-MAX_MODES + 1)
    window.localStorage.setItem(MODES_KEY, JSON.stringify(Object.fromEntries([...kept, [runId, mode]])))
  } catch {
    return
  }
}

export const rememberLoggedModes = (entries: CheckedOrderEntry[]) => {
  for (const entry of entries.filter((candidate) => candidate.mode === 'place' && candidate.status === 'running')) if (!readModes()[entry.id]) rememberOrderMode(entry.id, { kind: 'place' })
  for (const entry of entries.filter((candidate) => candidate.mode === 'repair' && candidate.first).slice(-3)) {
    if (!readModes()[entry.id]) rememberOrderMode(entry.id, { kind: 'repair', findings: entry.repairFindings ?? [], first: entry.first })
  }
}

export const orderModeOf = (runId: string): OrderMode | null => readModes()[runId] ?? null

const BUILDER_FILE = /[-_]builder\.\w+$/
const CONSTRUCTOR = /^New[A-Z0-9]/
const SMALL_SECTION = 10
const SEPARATE_PLUMBING = 40
const HUGE_SECTION = 250
const MANY_FUNCTIONS = 3
const PLUMBING_TITLE = /— plumbing$/
const NOT_A_FLOW = /plumbing|wiring|errors raised|builder|migration|→ removed/i
const CODE_FILE = /\.(go|tsx?|jsx?|py|kt|java|rs|rb|cs|swift)$/

const lineCount = (section: Section) => Object.values(section.keys).flat().length
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export const checkOrder = (sections: Section[]): string[] => {
  const findings: string[] = []
  const steps = sections.filter((section) => section.id !== UNSORTED_ID)
  const unsorted = sections.find((section) => section.id === UNSORTED_ID)
  if (unsorted && lineCount(unsorted) > 0) {
    findings.push(`${lineCount(unsorted)} changed lines are in no section, in ${Object.keys(unsorted.keys).map(fileName).join(', ')}: place every one of them.`)
  }
  for (const step of steps) {
    const paths = Object.keys(step.keys)
    const name = step.title.slice(step.title.lastIndexOf('.') + 1)
    if (step.kind !== 'approval' && CONSTRUCTOR.test(name) && lineCount(step) < SMALL_SECTION) {
      findings.push(`"${step.title}" is a constructor in a section of its own (${lineCount(step)} lines): put it into the section of its first caller, or with its type's methods.`)
    }
    const showsCode = (step.context ?? []).some((range) => !isTestPath(range.path))
    if (step.title.includes('→ tests') || (step.kind !== 'approval' && paths.length > 0 && paths.every(isTestPath) && !showsCode)) {
      findings.push(`"${step.title}" holds only tests and shows no function: title it after the function and give the whole function as \`context\`, or merge it into the function's section (an acceptance test goes with the endpoint it drives).`)
    }
    if (PLUMBING_TITLE.test(step.title) && lineCount(step) < SEPARATE_PLUMBING) {
      findings.push(`"${step.title}" is a plumbing section of only ${lineCount(step)} lines: put a data type's plumbing into its approval section, and a handler's, repository's or fake's declaration and constructor into the section of its first method.`)
    }
    const builderOnly = paths.length > 0 && paths.every((path) => BUILDER_FILE.test(path))
    if (step.kind !== 'approval' && !builderOnly && lineCount(step) > HUGE_SECTION && (step.defines ?? []).length > MANY_FUNCTIONS) {
      findings.push(`"${step.title}" has ${lineCount(step)} lines and declares ${(step.defines ?? []).length} names: if it holds several functions, give each its own section; one function with its tests may stay.`)
    }
    const isAFlow = (step.kind ?? 'code') === 'code' && !NOT_A_FLOW.test(step.title) && paths.some((path) => CODE_FILE.test(path) && !isTestPath(path) && !BUILDER_FILE.test(path))
    if (step.parentId === null && isAFlow && (step.calledBy ?? []).length === 0) {
      findings.push(`"${step.title}" is a root with no way in: give its \`calledBy\` — the user action, endpoint and caller that reach it, or the later caller on a branch built on this one.`)
    }
  }
  const builderFiles = new Map<string, string[]>()
  for (const step of steps) {
    for (const path of Object.keys(step.keys)) {
      if (BUILDER_FILE.test(path)) builderFiles.set(path, [...(builderFiles.get(path) ?? []), step.title])
    }
  }
  for (const [path, titles] of builderFiles) {
    if (titles.length > 1) findings.push(`The test builder file ${fileName(path)} is split over ${titles.length} sections (${titles.map((title) => `"${title}"`).join(', ')}): a builder file is one section.`)
  }
  const byTitle = new Map<string, number>()
  for (const step of steps) byTitle.set(step.title, (byTitle.get(step.title) ?? 0) + 1)
  for (const [title, count] of byTitle) {
    if (count > 1) findings.push(`${count} sections are all titled "${title}". If they are different functions, title each one \`Type.Method\` and keep them apart; merge them only if they really are the same function.`)
  }
  return findings
}

const MAX_PLACED_BY_APP = 10

export const placeUnsorted = (sections: Section[], diffs: ReadonlyMap<string, ParsedDiff>): { sections: Section[]; placed: number } => {
  const unsorted = sections.find((section) => section.id === UNSORTED_ID)
  if (!unsorted || lineCount(unsorted) === 0 || lineCount(unsorted) > MAX_PLACED_BY_APP) return { sections, placed: 0 }
  const added = new Map<string, Record<string, string[]>>()
  const left: Record<string, string[]> = {}
  let placed = 0
  for (const [path, keys] of Object.entries(unsorted.keys)) {
    const idxOf = new Map((diffs.get(path)?.lines ?? []).map((line) => [line.key, line.idx]))
    const owned = sections.flatMap((section) =>
      section.id === UNSORTED_ID ? [] : (section.keys[path] ?? []).flatMap((key) => (idxOf.has(key) ? [{ id: section.id, idx: idxOf.get(key) ?? 0 }] : [])),
    )
    for (const key of keys) {
      const at = idxOf.get(key)
      const nearest = at === undefined ? undefined : owned.reduce<{ id: string; idx: number } | undefined>((best, candidate) => (!best || Math.abs(candidate.idx - at) < Math.abs(best.idx - at) ? candidate : best), undefined)
      if (!nearest) {
        left[path] = [...(left[path] ?? []), key]
        continue
      }
      const ofSection = added.get(nearest.id) ?? {}
      ofSection[path] = [...(ofSection[path] ?? []), key]
      added.set(nearest.id, ofSection)
      placed++
    }
  }
  if (placed === 0) return { sections, placed }
  const merged = sections.flatMap((section) => {
    if (section.id === UNSORTED_ID) return Object.keys(left).length > 0 ? [{ ...section, keys: left }] : []
    const extra = added.get(section.id)
    if (!extra) return [section]
    const paths = [...new Set([...Object.keys(section.keys), ...Object.keys(extra)])]
    return [{ ...section, keys: Object.fromEntries(paths.map((path) => [path, [...(section.keys[path] ?? []), ...(extra[path] ?? [])]])) }]
  })
  return { sections: merged, placed }
}

export const repairPrompt = (findings: string[], withKinds: boolean): string =>
  [
    'Repair the review order you just gave me. It breaks the review-order rules in these places:',
    ...findings.map((finding) => `- ${finding}`),
    '',
    'Fix exactly these. Keep every other section, its title and its place as they are. The rules and the lines to cover are those of my order request above.',
    'Do NOT modify, commit or push anything for this request.',
    '',
    `End your reply with exactly one fenced json block holding the whole corrected order, every section, in the same shape as before: {"sections":[{"id":"a","parent":null,${withKinds ? '"kind":"code",' : ''}"tag":"logic","title":"...","what":"...","calledBy":["..."],${withKinds ? '"defines":["..."],' : ''}"context":[...],"ranges":[...]}]}`,
  ].join('\n')

const mergeRanges = (numbers: number[]): [number, number][] =>
  [...new Set(numbers)]
    .sort((a, b) => a - b)
    .reduce<[number, number][]>((ranges, value) => {
      const last = ranges[ranges.length - 1]
      if (last && value <= last[1] + 1) last[1] = value
      else ranges.push([value, value])
      return ranges
    }, [])

const isChange = (line: { kind: string }) => line.kind !== 'ctx'

export interface KeptOrder {
  plans: SectionPlan[]
  unplaced: PendingFile[]
}

export const keptOrder = (
  sections: Section[],
  diffs: ReadonlyMap<string, ParsedDiff>,
  viewed: ViewedState,
  orderedKeys: Record<string, string[]>,
): KeptOrder => {
  const steps = sections.filter((section) => section.id !== UNSORTED_ID)
  const fileMoved = (path: string) => {
    const before = orderedKeys[path]
    const diff = diffs.get(path)
    if (!before || !diff) return before !== undefined || diff !== undefined
    const now = diff.lines.length === 0 ? [WHOLE_FILE_KEY] : diff.lines.filter(isChange).map((line) => line.key)
    return now.length !== before.length || now.some((key, position) => key !== before[position])
  }
  const ownerOf = new Map<string, number>()
  steps.forEach((step, position) => {
    for (const [path, keys] of Object.entries(step.keys)) {
      for (const key of keys) if (!ownerOf.has(`${path}|${key}`)) ownerOf.set(`${path}|${key}`, position)
    }
  })
  const kept: Map<string, number[]>[] = steps.map(() => new Map())
  const wholeFiles: string[][] = steps.map(() => [])
  const unplaced: PendingFile[] = []
  for (const [path, diff] of diffs) {
    const seen = viewedOf(viewed, path)
    if (diff.lines.length === 0) {
      if (seen.has(WHOLE_FILE_KEY)) continue
      const owner = ownerOf.get(`${path}|${WHOLE_FILE_KEY}`)
      if (owner === undefined) unplaced.push({ path, ranges: [] })
      else wholeFiles[owner].push(path)
      continue
    }
    const loose: number[] = []
    for (const hunk of diff.hunks) {
      const anchors = anchorsOf(hunk)
      hunk.lines.forEach((line, position) => {
        if (!isChange(line) || seen.has(line.key)) return
        const owner = ownerOf.get(`${path}|${line.key}`)
        if (owner === undefined) loose.push(anchors[position])
        else kept[owner].set(path, [...(kept[owner].get(path) ?? []), anchors[position]])
      })
    }
    if (loose.length > 0) unplaced.push({ path, ranges: mergeRanges(loose) })
  }
  const plans = steps.map((step, position): SectionPlan => ({
    id: step.id,
    parent: step.parentId,
    title: step.title,
    calledBy: step.calledBy ?? [],
    kind: step.kind ?? 'code',
    defines: step.defines ?? [],
    why: step.why,
    ranges: [
      ...wholeFiles[position].map((path) => ({ path })),
      ...[...kept[position]].flatMap(([path, numbers]) => mergeRanges(numbers).map(([start, end]) => ({ path, start, end }))),
    ],
    context: (step.context ?? []).filter((range) => !fileMoved(range.path)),
    ...(step.tag ? { tag: step.tag } : {}),
  }))
  return { plans, unplaced }
}

const describeRanges = (ranges: SectionRange[]) => {
  const byPath = new Map<string, string[]>()
  for (const range of ranges) {
    const label = range.start === undefined ? 'whole file' : range.start === range.end ? `${range.start}` : `${range.start}-${range.end}`
    byPath.set(range.path, [...(byPath.get(range.path) ?? []), label])
  }
  return [...byPath].map(([path, labels]) => `${path}: ${labels.join(', ')}`).join('; ')
}

export const placePrompt = (pr: PrContext, order: KeptOrder, cycleNumber: number, skill: string, typesFirst: string | null): string =>
  [
    `I am reviewing PR ${pr.repo}#${pr.number} "${pr.title}" — branch \`${pr.headRef}\` into \`${pr.baseRef}\`, reviewed at commit ${pr.headSha}. The branch is checked out at \`${pr.worktree}\`; work there.`,
    `This is review cycle ${cycleNumber}. New commits landed after you made the review order. Keep that order and place only the new lines into it.`,
    '',
    'The rules of the order are still these:',
    '',
    '<review-order-rules>',
    skill.trim(),
    ...(typesFirst ? ['', typesFirst.trim()] : []),
    '</review-order-rules>',
    '',
    'The order as it stands, in reading order. Keep these steps, their titles and their sequence (lines are numbers of the NEW file at this commit). A step with no lines left comes back when you give it lines:',
    ...order.plans.map(
      (plan) => `- ${plan.id}${plan.parent ? ` (called by ${plan.parent})` : ''} "${plan.title}" — ${plan.ranges.length > 0 ? describeRanges(plan.ranges) : 'no lines left: they changed or are viewed'}`,
    ),
    '',
    'Place exactly these lines (nothing else needs placing):',
    ...order.unplaced.map((file) => `- ${describeRanges(file.ranges.length === 0 ? [{ path: file.path }] : file.ranges.map(([start, end]) => ({ path: file.path, start, end })))}`),
    '',
    'For every line: when it belongs to the function of an existing step, add it to that step — return the step with its `id` and only the added `ranges`. Otherwise make a new step with an id of your own and say where it goes: `after` is the id of the step it follows in reading order (null to put it first), `parent` is the id of the step whose code calls it (null for a root).',
    'Line numbers moved with the new commits, so for every step you return, existing or new, give its `context` again at this commit, as the rules say: the rest of the function and of its direct tests.',
    `To read the change: \`git fetch origin ${pr.headRef} ${pr.baseRef}\`, then \`git diff origin/${pr.baseRef}...${pr.headSha}\`.`,
    'Do NOT modify, commit or push anything for this request.',
    '',
    'End your reply with exactly one fenced json block of this shape — only the steps that get lines, and the new steps:',
    '```json',
    '{"sections":[{"id":"s3","tag":"logic","context":[{"path":"path/in/repo","start":1,"end":9}],"ranges":[{"path":"path/in/repo","start":10,"end":12}]},{"id":"n1","after":"s3","parent":"s1","tag":"plumbing","title":"...","what":"...","calledBy":["..."],"context":[],"ranges":[{"path":"path/in/repo","start":40,"end":60}]}]}',
    '```',
  ].join('\n')

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const textOf = (value: unknown): string | null => (typeof value === 'string' || typeof value === 'number' ? String(value) : null)

const toRanges = (value: unknown): SectionRange[] =>
  Array.isArray(value)
    ? value.flatMap((range: unknown): SectionRange[] => {
        if (!isRecord(range) || typeof range.path !== 'string') return []
        if (typeof range.start !== 'number') return [{ path: range.path }]
        return [{ path: range.path, start: range.start, end: typeof range.end === 'number' ? range.end : range.start }]
      })
    : []

export const extractPlaced = (answer: string): number => {
  const json = extractJson(answer)
  if (!isRecord(json) || !Array.isArray(json.sections)) return 0
  return json.sections.flatMap((value: unknown) => (isRecord(value) ? toRanges(value.ranges) : [])).reduce((sum, range) => sum + (range.start === undefined ? 1 : (range.end ?? range.start) - range.start + 1), 0)
}

export const mergePlacement = (kept: SectionPlan[], answer: string): SectionPlan[] => {
  const json = extractJson(answer)
  if (!isRecord(json) || !Array.isArray(json.sections)) throw new Error('The JSON block has no "sections" list.')
  const plans = kept.map((plan) => ({ ...plan, ranges: [...plan.ranges] }))
  const known = new Set(plans.map((plan) => plan.id))
  json.sections.forEach((value: unknown, position: number) => {
    if (!isRecord(value)) return
    const id = textOf(value.id) ?? `n${position + 1}`
    const ranges = toRanges(value.ranges)
    const context = toRanges(value.context).filter((range) => range.start !== undefined)
    const existing = known.has(id) ? plans.find((plan) => plan.id === id) : undefined
    if (existing) {
      existing.ranges.push(...ranges)
      if (Array.isArray(value.context)) existing.context = context
      if (ranges.length > 0 && toStepTag(value.tag)) existing.tag = toStepTag(value.tag)
      return
    }
    const created: SectionPlan = {
      id: known.has(id) ? `n${position + 1}-${id}` : id,
      parent: textOf(value.parent),
      title: typeof value.title === 'string' ? value.title : `New step ${position + 1}`,
      calledBy: Array.isArray(value.calledBy) ? value.calledBy.filter((caller): caller is string => typeof caller === 'string') : [],
      kind: SECTION_KINDS.find((kind) => kind === value.kind) ?? 'code',
      defines: Array.isArray(value.defines) ? value.defines.filter((name): name is string => typeof name === 'string') : [],
      why: typeof value.what === 'string' ? value.what : '',
      ranges,
      context,
      ...(toStepTag(value.tag) ? { tag: toStepTag(value.tag) } : {}),
    }
    const after = textOf(value.after)
    const at = after === null ? -1 : plans.findIndex((plan) => plan.id === after)
    let insertAt = after === null ? 0 : at === -1 ? plans.length : at + 1
    if (at !== -1) {
      const descendants = new Set([plans[at].id])
      while (insertAt < plans.length && plans[insertAt].parent !== null && descendants.has(plans[insertAt].parent ?? '') && created.parent !== plans[at].id) {
        descendants.add(plans[insertAt].id)
        insertAt++
      }
    }
    plans.splice(insertAt, 0, created)
    known.add(created.id)
  })
  return plans
}
