import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { setViewed, WHOLE_FILE_KEY } from '../lib/viewed'
import { emptyReview, type ReviewCycle, type ReviewState, type Section, type SectionKind } from './types'
import { buildThreads, collapsesByDefault, openAsks, previewOf, repliesToRead, transcriptOf } from './threads'
import { labelPrompt, toConsoleItems } from '../lib/transcript'
import { clickMatches, readTextSizes, withClickKey } from '../lib/settings'
import { feedbackReport } from './feedbackReport'
import { askPrompt, commentFollowUpPrompt, explainPrompt, fieldsPrompt, followUpPrompt, orderPrompt, parseFields, parseReviewResult, reviewPrompt } from './prompts'
import {
  linkSymbols,
  narrowTargets,
  findUses,
  isTestPath,
  useModeOf,
  typeStepFor,
  shownKeysOf,
  declarationIndex,
  declarationOf,
  symbolPattern,
} from './sections'
import { ancestorsOf, anchorsOf, assignSections, depthsOf, describeSection, parsePlan, pendingFiles, scopeDiff, snapshotKeys, UNSORTED_ID } from './sections'

const A = parsePatch(
  ['@@ -1,6 +1,7 @@', ' one', '-two', '+TWO', '+extra', ' three', ' four', ' five', '+six'].join('\n'),
)
const B = parsePatch(['@@ -10,2 +10,2 @@', ' ctx', '-gone'].join('\n'))
const diffs = new Map([
  ['a.go', A],
  ['b.go', B],
  ['bin.png', parsePatch('')],
])
const plan = (title: string, ...ranges: [string, number?, number?][]) => ({
  id: title,
  parent: null as string | null,
  calledBy: [] as string[],
  kind: 'code' as SectionKind,
  defines: [] as string[],
  title,
  why: '',
  ranges: ranges.map(([path, start, end]) => (start === undefined ? { path } : { path, start, end })),
})
const keysOf = (diff: typeof A, ...idxs: number[]) => idxs.map((idx) => diff.lines[idx].key)

describe('anchorsOf', () => {
  it('anchors a removed line to the new line that follows it', () => {
    expect(anchorsOf(A.hunks[0])).toEqual([1, 2, 2, 3, 4, 5, 6, 7])
    expect(anchorsOf(B.hunks[0])).toEqual([10, 11])
  })
})

describe('pendingFiles', () => {
  it('lists unviewed changed lines as merged new-file ranges', () => {
    expect(pendingFiles(diffs, {})).toEqual([
      { path: 'a.go', ranges: [[2, 3], [7, 7]] },
      { path: 'b.go', ranges: [[11, 11]] },
      { path: 'bin.png', ranges: [] },
    ])
  })

  it('leaves out what is already viewed', () => {
    const viewed = setViewed(setViewed({}, 'a.go', keysOf(A, 1, 2, 3), true), 'bin.png', [WHOLE_FILE_KEY], true)
    expect(pendingFiles(diffs, viewed).map((file) => file.path)).toEqual(['a.go', 'b.go'])
    expect(pendingFiles(diffs, viewed)[0].ranges).toEqual([[7, 7]])
  })
})

describe('assignSections', () => {
  it('partitions the diff: changes by range, context to the nearest change, leftovers to Unsorted', () => {
    const sections = assignSections([plan('top', ['a.go', 7, 7]), plan('swap', ['a.go', 2, 3])], diffs, {}, null)
    expect(sections.map((section) => [section.id, section.title])).toEqual([
      ['s1', 'top'],
      ['s2', 'swap'],
      [UNSORTED_ID, 'Changes in no step'],
    ])
    expect(sections[0].keys).toEqual({ 'a.go': keysOf(A, 6, 7) })
    expect(sections[1].keys).toEqual({ 'a.go': keysOf(A, 0, 1, 2, 3, 4, 5) })
    expect(sections[2].keys).toEqual({ 'b.go': keysOf(B, 0, 1), 'bin.png': [WHOLE_FILE_KEY] })
  })

  it('takes a whole file when the range has no lines, and drops empty sections', () => {
    const sections = assignSections([plan('none', ['zzz.go']), plan('all', ['a.go'], ['bin.png'], ['b.go'])], diffs, {}, null)
    expect(sections.map((section) => section.id)).toEqual(['s2'])
    expect(Object.keys(sections[0].keys)).toEqual(['a.go', 'b.go', 'bin.png'])
  })

  it('skips viewed changes and the context that belongs to them', () => {
    const viewed = setViewed({}, 'a.go', keysOf(A, 1, 2, 3), true)
    const [only] = assignSections([plan('all', ['a.go'])], new Map([['a.go', A]]), viewed, null)
    expect(only.keys).toEqual({ 'a.go': keysOf(A, 6, 7) })
  })

  it('flags sections holding lines that did not exist in the previous cycle', () => {
    const previous = { ...snapshotKeys(diffs), 'a.go': keysOf(A, 1, 2, 3) }
    const sections = assignSections([plan('top', ['a.go', 7, 7]), plan('swap', ['a.go', 2, 3])], diffs, {}, previous)
    expect(sections.map((section) => section.changedSinceLastCycle)).toEqual([true, false, false])
  })
})

describe('call tree', () => {
  const child = (title: string, parent: string | null, ...ranges: [string, number?, number?][]) => ({
    ...plan(title, ...ranges),
    parent,
  })

  it('keeps the caller as parent, skipping callers that ended up empty', () => {
    const sections = assignSections(
      [child('root', null, ['a.go', 7, 7]), child('empty', 'root', ['zzz.go']), child('leaf', 'empty', ['a.go', 2, 3])],
      new Map([['a.go', A]]),
      {},
      null,
    )
    expect(sections.map((section) => [section.id, section.parentId])).toEqual([
      ['s1', null],
      ['s3', 's1'],
    ])
    expect([...depthsOf(sections)]).toEqual([
      ['s1', 0],
      ['s3', 1],
    ])
    expect(ancestorsOf(sections, 's3').map((section) => section.title)).toEqual(['root'])
  })

  it('treats a parent that comes later, or is unknown, as no parent', () => {
    const sections = assignSections(
      [child('first', 'second', ['a.go', 7, 7]), child('second', 'nobody', ['a.go', 2, 3])],
      new Map([['a.go', A]]),
      {},
      null,
    )
    expect(sections.map((section) => section.parentId)).toEqual([null, null])
  })
})

describe('types: approved last, no overview step', () => {
  const typed = (title: string, kind: SectionKind, ...ranges: [string, number?, number?][]) => ({
    ...plan(title, ...ranges),
    kind,
  })
  const sections = assignSections(
    [
      typed('Thing — overview', 'orientation', ['a.go', 2, 3]),
      typed('useIt', 'code', ['a.go', 7, 7]),
      typed('Thing — approve the shape', 'approval', ['a.go', 2, 3]),
    ],
    new Map([['a.go', A]]),
    {},
    null,
  )

  it('drops an overview step and gives the type lines to the approval step', () => {
    expect(sections.map((section) => [section.title, section.kind])).toEqual([
      ['useIt', 'code'],
      ['Thing — approve the shape', 'approval'],
    ])
    expect(sections[1].keys).toEqual({ 'a.go': keysOf(A, 0, 1, 2, 3, 4, 5) })
    expect(sections.every((section) => section.previewKeys === undefined)).toBe(true)
  })

  it('sends lines that only an overview claimed to Unsorted, so they are still reviewed', () => {
    const only = assignSections([typed('Thing — overview', 'orientation', ['a.go', 2, 3])], new Map([['a.go', A]]), {}, null)
    expect(only.map((section) => section.id)).toEqual([UNSORTED_ID])
  })

  it('offers the field table on the approval step only', () => {
    expect(typeStepFor(sections[1])?.id).toBe(sections[1].id)
    expect(typeStepFor(sections[0])).toBeNull()
  })
})

describe('drill-in symbols', () => {
  const named = (id: string, title: string, extra: Partial<Section> = {}): Section => ({
    id,
    parentId: null,
    title,
    why: '',
    changedSinceLastCycle: false,
    keys: {},
    ...extra,
  })

  it('recognises declarations at the start of a line only', () => {
    expect(declarationOf('func (r *PricingSetup) Clone() PricingSetup {')).toEqual({
      name: 'Clone',
      label: 'PricingSetup.Clone',
      kind: 'method on PricingSetup',
      isMethod: true,
    })
    expect(declarationOf('func (ImportPicks) PickedColumns() []string {')).toMatchObject({
      name: 'PickedColumns',
      label: 'ImportPicks.PickedColumns',
    })
    expect(declarationOf('func refuse(file File) error {')).toMatchObject({ kind: 'function', isMethod: false })
    expect(declarationOf('type ServiceKey string')).toMatchObject({ kind: 'type', label: 'ServiceKey' })
    expect(declarationOf('export const buildReport = (run: Run) => {')).toMatchObject({ kind: 'const', label: 'buildReport' })
    expect(declarationOf('export interface RecapReport {')).toMatchObject({ kind: 'interface', isMethod: false })
    expect(declarationOf('func PricesOf[T any](items []T) {')?.label).toBe('PricesOf')
    expect(declarationOf('type ServiceKey string')?.name).toBe('ServiceKey')
    expect(declarationOf('export const buildReport = (run: Run) => {')?.name).toBe('buildReport')
    expect(declarationOf('export interface RecapReport {')?.name).toBe('RecapReport')
    expect(declarationOf('\tServiceKey string')).toBeNull()
    expect(declarationOf('  const local = 1')).toBeNull()
    expect(declarationOf('return ServiceKey(x)')).toBeNull()
  })

  it('maps each declared name to the step that shows its declaration, keeping every candidate', () => {
    const code = parsePatch(
      [
        '@@ -1,2 +1,9 @@',
        '+type ServiceKey string',
        '+',
        '+func (s Setup) Clone() Setup {',
        '+}',
        '+',
        '+func (p Picks) Clone() Picks {',
        '+}',
        '-type Gone int',
        ' func untouched() {',
      ].join('\n'),
    )
    const keysAt = (...idxs: number[]) => ({ 'm/x.go': idxs.map((idx) => code.lines[idx].key) })
    const index = declarationIndex(
      [
        named('s1', 'Types — overview', { kind: 'orientation', previewKeys: keysAt(0) }),
        named('s2', 'one', { keys: keysAt(0, 2, 3) }),
        named('s3', 'two', { keys: keysAt(5, 6, 7) }),
      ],
      new Map([['m/x.go', code]]),
    )
    expect([...index]).toEqual([
      ['ServiceKey', [{ sectionId: 's1', label: 'type · x.go:1', isMethod: false, directory: 'm' }]],
      [
        'Clone',
        [
          { sectionId: 's2', label: 'method on Setup · x.go:3', isMethod: true, directory: 'm' },
          { sectionId: 's3', label: 'method on Picks · x.go:6', isMethod: true, directory: 'm' },
        ],
      ],
    ])
  })

  it('uses the dot before a name to tell a method from a plain function of the same name', () => {
    const method = { sectionId: 's1', label: 'm', isMethod: true, directory: 'model' }
    const plain = { sectionId: 's2', label: 'f', isMethod: false, directory: 'model' }
    const otherMethod = { sectionId: 's3', label: 'm2', isMethod: true, directory: 'model' }
    expect(narrowTargets([method, plain], 'saved')).toEqual([method])
    expect(narrowTargets([method, plain], '')).toEqual([method])
    expect(narrowTargets([method, plain], undefined)).toEqual([plain])
    expect(narrowTargets([method, plain], 'model')).toEqual([plain])
    expect(narrowTargets([plain], 'pricing')).toEqual([plain])
    expect(narrowTargets([method], undefined)).toEqual([method])
    expect(narrowTargets([method, otherMethod, plain], 'x')).toEqual([method, otherMethod])
  })

  it('finds uses in the changes by how the name is called, production before tests', () => {
    const code = parsePatch(
      [
        '@@ -1,1 +1,9 @@',
        '+func (p Picks) Columns() []string {',
        '+func Columns(file File) []string {',
        '+\tall := picks.Columns()',
        '+\treturn Columns(file)',
        '+\t// Columns() explains itself',
        '-\told := picks.Columns()',
        '+\tother := model.Columns(file)',
      ].join('\n'),
    )
    const test = parsePatch(['@@ -1,1 +1,2 @@', '+\tgot := picks.Columns()', '+\twant := Columns(f)'].join('\n'))
    const diffsWithTest = new Map([
      ['pkg/model/x_test.go', test],
      ['pkg/model/x.go', code],
    ])
    const sections = [
      named('s1', 'one', { keys: { 'pkg/model/x.go': code.lines.map((line) => line.key) } }),
      named('s2', 'tests', { keys: { 'pkg/model/x_test.go': test.lines.map((line) => line.key) } }),
    ]
    const targets = declarationIndex(sections, diffsWithTest).get('Columns')!
    const found = (mode: 'method' | 'plain' | 'any') =>
      findUses('Columns', mode, sections, diffsWithTest, targets).map((use) => `${use.isTest ? 'test' : 'prod'}:${use.lineNo}:${use.text}`)
    expect(found('method')).toEqual(['prod:3:all := picks.Columns()', 'test:1:got := picks.Columns()'])
    expect(found('plain')).toEqual(['prod:4:return Columns(file)', 'prod:6:other := model.Columns(file)', 'test:2:want := Columns(f)'])
    expect(found('any')).toHaveLength(5)
    expect(useModeOf(targets, 'picks')).toBe('method')
    expect(useModeOf(targets, undefined)).toBe('plain')
    expect(useModeOf(targets, 'model')).toBe('plain')
    expect(useModeOf([], undefined)).toBe('any')
    expect(isTestPath('a/b.test.tsx')).toBe(true)
    expect(isTestPath('a/latest.go')).toBe(false)
  })

  it('counts a call through an import alias of the declaring package as a plain use, but not a method of the same name', () => {
    const declared = parsePatch(['@@ -0,0 +1,2 @@', '+func NewReq(role *Role, confirmed bool) *Req {', '+}'].join('\n'))
    const test = parsePatch(
      [
        '@@ -0,0 +1,8 @@',
        '+import (',
        '+\tccApi "github.com/a/m/go/contacts/api"',
        '+\tccModel "github.com/a/m/go/contacts/model"',
        '+)',
        '+\terr := c.send(id, *ccApi.NewReq(nil, false))',
        '+\tother := ccModel.NewReq()',
        '+\tbuilt := c.NewReq()',
      ].join('\n'),
    )
    const acceptance = parsePatch(['@@ -1,1 +1,2 @@', '+import contactsApi "github.com/a/m/go/contacts/api"', '+\tc.invite(*contactsApi.NewReq(nil, true))'].join('\n'))
    const diffs = new Map([
      ['go/contacts/api/req.go', declared],
      ['go/contacts/handler/h_test.go', test],
      ['go/mgmt/acceptance/a_test.go', acceptance],
    ])
    const sections = [...diffs].map(([path, diff], position) => named(`s${position}`, path, { keys: { [path]: diff.lines.map((line) => line.key) } }))
    const targets = declarationIndex(sections, diffs).get('NewReq')!
    expect(findUses('NewReq', 'plain', sections, diffs, targets).map((use) => `${use.path}:${use.lineNo}`)).toEqual([
      'go/contacts/handler/h_test.go:5',
      'go/mgmt/acceptance/a_test.go:2',
    ])
  })

  it('matches a click only on its exact modifiers and swaps on a clash', () => {
    const none = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }
    expect(clickMatches('meta', { ...none, metaKey: true })).toBe(true)
    expect(clickMatches('meta', { ...none, ctrlKey: true })).toBe(true)
    expect(clickMatches('meta', { ...none, metaKey: true, altKey: true })).toBe(false)
    expect(clickMatches('alt', { ...none, altKey: true })).toBe(true)
    expect(clickMatches('metaAlt', { ...none, metaKey: true, altKey: true })).toBe(true)
    expect(clickMatches('alt', none)).toBe(false)
    const base = { textSizes: readTextSizes(undefined), typesFirst: false, drillKey: 'meta' as const, usesKey: 'alt' as const, shortcuts: {} }
    expect(withClickKey(base, 'usesKey', 'meta')).toMatchObject({ usesKey: 'meta', drillKey: 'alt' })
    expect(withClickKey(base, 'usesKey', 'shift')).toMatchObject({ usesKey: 'shift', drillKey: 'meta' })
  })

  it('records what stands before the dot of a linked name, across highlight spans', () => {
    const pattern = symbolPattern(['refuse'])!
    const link = (q: string | null) =>
      `<span class="drill" data-sym="refuse"${q === null ? '' : ` data-q="${q}"`} title="⌘-click to open its review step">refuse</span>`
    expect(linkSymbols('return <span>saved</span><span>.</span><span>refuse</span>(x)', pattern)).toBe(
      `return <span>saved</span><span>.</span><span>${link('saved')}</span>(x)`,
    )
    expect(linkSymbols('return refuse(x)', pattern)).toBe(`return ${link(null)}(x)`)
    expect(linkSymbols('f(a).refuse(x)', pattern)).toBe(`f(a).${link('')}(x)`)
  })

  it('links whole identifiers in text, never inside tags or html entities', () => {
    const pattern = symbolPattern(['PricesOf', 'amp'])!
    expect(linkSymbols('x := <span style="color:#PricesOf">pricing</span>.PricesOf(a) &amp; PricesOfAll', pattern)).toBe(
      'x := <span style="color:#PricesOf">pricing</span>.<span class="drill" data-sym="PricesOf" data-q="pricing" title="⌘-click to open its review step">PricesOf</span>(a) &amp; PricesOfAll',
    )
    expect(symbolPattern([])).toBeNull()
  })
})

describe('describeSection', () => {
  const section = (why: string, calledBy?: string[]) => ({
    id: 's1',
    parentId: null,
    title: 'T',
    why,
    calledBy,
    changedSinceLastCycle: false,
    keys: {},
  })

  it('uses the callers the order gave', () => {
    expect(describeSection(section('Copies it.', ['A', 'B']))).toEqual({ what: 'Copies it.', calledBy: ['A', 'B'] })
  })

  it('pulls callers out of an older one-sentence description', () => {
    expect(
      describeSection(section('Deep-copies matches and import; also called by `SetPricingSetup`, `AppliedFor` and `repicked`.')),
    ).toEqual({ what: 'Deep-copies matches and import.', calledBy: ['SetPricingSetup', 'AppliedFor', 'repicked'] })
  })

  it('leaves a description without callers alone', () => {
    expect(describeSection(section('Just a step.'))).toEqual({ what: 'Just a step.', calledBy: [] })
    expect(describeSection(section('Also called by nobody we can name.'))).toEqual({
      what: 'Also called by nobody we can name.',
      calledBy: [],
    })
  })
})

describe('scopeDiff', () => {
  it('keeps only the chosen lines, splitting a hunk where the section has a gap', () => {
    const scoped = scopeDiff(A, new Set(keysOf(A, 0, 1, 6, 7)))
    expect(scoped.hunks.map((hunk) => [hunk.header, hunk.lines.map((line) => line.idx)])).toEqual([
      ['@@ -1,6 +1,7 @@', [0, 1]],
      ['lines 6–7', [6, 7]],
    ])
    expect(scoped.hunks[0].joinsNext).toBe(true)
    expect(scoped.hunks[0].gapBefore).toBeUndefined()
    expect(scoped.hunks[1].gapBefore?.map((line) => line.idx)).toEqual([2, 3, 4, 5])
    expect(scoped.hunks[1].joinsNext).toBeUndefined()
    expect(scoped.lines.map((line) => line.idx)).toEqual([0, 1, 6, 7])
  })
})

describe('scopeDiff across hunks', () => {
  it('does not treat the space between two real hunks, or skipped leading lines, as a gap', () => {
    const two = parsePatch(['@@ -1,2 +1,2 @@', ' a', '+b', '@@ -9,2 +9,2 @@', ' c', '+d'].join('\n'))
    const scoped = scopeDiff(two, new Set([two.lines[1].key, two.lines[3].key]))
    expect(scoped.hunks.map((hunk) => [hunk.header, hunk.gapBefore, hunk.joinsNext])).toEqual([
      ['line 2', undefined, undefined],
      ['line 10', undefined, undefined],
    ])
  })
})

describe('parsePlan', () => {
  it('reads the last json block and normalises ranges', () => {
    const text =
      'thinking ```json\n{"sections":[]}\n``` final:\n```json\n{"sections":[{"title":"T","what":"w","calledBy":["A.b (x.go, unchanged)",7],"ranges":[{"path":"a.go","start":3},{"path":"b.go"}]}]}\n```'
    expect(parsePlan(text)).toEqual([
      { id: 'p1', parent: null, title: 'T', kind: 'code', defines: [], calledBy: ['A.b (x.go, unchanged)'], why: 'w', ranges: [{ path: 'a.go', start: 3, end: 3 }, { path: 'b.go' }], context: [] },
    ])
  })

  it('reads context ranges, by path or by file, and drops ones without a line', () => {
    const text = '```json\n{"sections":[{"title":"T","ranges":[{"path":"a.go","start":3}],"context":[{"path":"a.go","start":10,"end":20},{"file":"b.go","start":4},{"path":"c.go"}]}]}\n```'
    expect(parsePlan(text)[0].context).toEqual([
      { path: 'a.go', start: 10, end: 20 },
      { path: 'b.go', start: 4, end: 4 },
    ])
  })

  it('explains what is wrong', () => {
    expect(() => parsePlan('no json here')).toThrow('valid JSON block')
    expect(() => parsePlan('```json\n{"x":1}\n```')).toThrow('"sections"')
    expect(() => parsePlan('```json\n{"sections":[{"ranges":[{}]}]}\n```')).toThrow('names no file')
  })
})

describe('prompts', () => {
  const pr = { repo: 'o/r', number: 7, title: 'T', baseRef: 'master', headRef: 'feat/x', headSha: 'abc123', worktree: '/w/x' }

  it('asks for an order over the pending ranges without touching code', () => {
    const prompt = orderPrompt(pr, pendingFiles(diffs, {}), 2, 'RULES-TEXT')
    expect(prompt).toContain('review cycle 2')
    expect(prompt).toContain('- a.go: 2-3, 7')
    expect(prompt).toContain('- bin.png (whole file)')
    expect(prompt).toContain('git diff origin/master...abc123')
    expect(prompt).toContain('Do NOT modify')
    expect(prompt).toContain('<review-order-rules>\n\nRULES-TEXT'.replace('\n\n', '\n'))
    expect(prompt).toContain('"parent":null')
    expect(prompt).toContain('"context":[')
    expect(prompt).not.toContain('Branches built on this one')
    expect(prompt).not.toContain('removed since the last review')
  })

  it('names the branches built on the PR and the commit reviewed last', () => {
    const prompt = orderPrompt(pr, pendingFiles(diffs, {}), 3, 'RULES', null, '', { stackedBranches: ['feat/y'], lastReviewedSha: 'old999' })
    expect(prompt).toContain('- origin/feat/y')
    expect(prompt).toContain('git diff old999..abc123')
    expect(orderPrompt(pr, pendingFiles(diffs, {}), 3, 'RULES', null, '', { lastReviewedSha: 'abc123' })).not.toContain('removed since the last review')
  })

  it('sends each comment with its place and code, and asks to push', () => {
    const prompt = reviewPrompt(
      pr,
      [
        { id: 3, sectionId: 's1', path: 'a.go', lineKey: 'k', lineLabel: 'line 12', excerpt: '  x := 1', text: 'why?', createdAt: '' },
        { id: 4, sectionId: 's1', path: null, lineKey: null, lineLabel: 'Section "top"', excerpt: '', text: 'rename', createdAt: '' },
      ],
      1,
    )
    expect(prompt).toContain('### Comment 3\nWhere: a.go line 12\nCode: `x := 1`\nMe: why?')
    expect(prompt).toContain('### Comment 4\nWhere: Section "top"\nMe: rename')
    expect(prompt).toContain('push to `origin feat/x`')
  })

  it('asks to explain only the shown lines, numbered and signed', () => {
    const prompt = explainPrompt(pr, { title: 'Build', why: 'builds prices' }, 'a.go', A.lines.slice(0, 3))
    expect(prompt).toContain('section "Build" (builds prices), in \`a.go\`')
    expect(prompt).toContain('Explain ONLY the change in the lines below')
    expect(prompt).toContain('    1  one\n    2 -two\n    2 +TWO')
    expect(prompt).toContain('Do NOT modify')
  })

  it('asks a question about one line with the code around it, and keeps follow-ups short', () => {
    const prompt = askPrompt(pr, 'a.go', 'line 2', A.lines.slice(0, 3), 'why upper case?')
    expect(prompt).toContain('question about \`a.go\` line 2')
    expect(prompt).toContain('    2 +TWO')
    expect(prompt).toContain('Question: why upper case?')
    expect(prompt).toContain('lead with the direct answer')
    expect(prompt).toContain('Do NOT modify')
    const followUp = followUpPrompt('a.go', 'line 2', 'and tests?')
    expect(followUp.startsWith('Follow-up on \`a.go\` line 2 (same rules: short readable markdown')).toBe(true)
    expect(followUp.endsWith('change nothing): and tests?')).toBe(true)
  })

  it('adds the types-first rules and their fields only when asked', () => {
    const plain = orderPrompt(pr, pendingFiles(diffs, {}), 1, 'RULES')
    const typed = orderPrompt(pr, pendingFiles(diffs, {}), 1, 'RULES', 'TYPES-FIRST')
    expect(plain).not.toContain('"kind"')
    expect(typed).toContain('RULES\n\nTYPES-FIRST\n</review-order-rules>')
    expect(typed).toContain('"kind":"code"')
    expect(typed).toContain('"defines"')
    expect(plain).not.toContain('new order because')
    expect(orderPrompt(pr, pendingFiles(diffs, {}), 1, 'RULES', null, ' steps too big ')).toContain(
      'I am asking for a new order because: steps too big — make sure the new order fixes that.',
    )
  })

  it('asks for a field table tied to step ids, and keeps only known ids', () => {
    const prompt = fieldsPrompt(pr, 'Thing', [{ path: 'a.go', lines: A.lines.slice(1, 3) }], [{ id: 's1', title: 'useIt' }])
    expect(prompt).toContain('- s1: useIt')
    expect(prompt).toContain('a.go:\n    2 -two\n    2 +TWO')
    expect(
      parseFields(
        '```json\n{"fields":[{"name":"A","purpose":"p","setIn":["s1","zz"],"readIn":"no"},{"purpose":"x"}]}\n```',
        new Set(['s1']),
      ),
    ).toEqual([{ name: 'A', purpose: 'p', setIn: ['s1'], readIn: [] }])
  })

  it('adds the reply rules and quotes the earlier thread for a follow-up comment', () => {
    const prompt = reviewPrompt(
      pr,
      [{ id: 9, sectionId: null, path: 'a.go', lineKey: 'k', lineLabel: 'line 2', excerpt: 'x', text: 'then rename it', createdAt: '', replyTo: 3 }],
      2,
      'REPLY-RULES',
      { 9: 'Me: why?\nYou: because' },
    )
    expect(prompt).toContain('<review-reply-rules>\nREPLY-RULES\n</review-reply-rules>')
    expect(prompt).toContain('### Comment 9 (follow-up to comment 3)\nWhere: a.go line 2\nCode: `x`\nEarlier in this thread:\nMe: why?\nYou: because\nMe: then rename it')
    expect(prompt).toContain('done | partly | not-done | answered | question')
    const followUp = commentFollowUpPrompt(pr, { id: 3, path: 'a.go', lineLabel: 'line 2', excerpt: 'x' }, 'Me: why?\nYou: because', 'sure?')
    expect(followUp).toContain('continues my review comment 3 on `a.go` line 2')
    expect(followUp).toContain('Do NOT modify')
    expect(followUp.endsWith('Me: sure?')).toBe(true)
  })

  it('parses replies and tolerates unknown statuses', () => {
    const result = parseReviewResult(
      'done\n```json\n{"summary":"S","replies":[{"id":3,"status":"fixed","text":"a"},{"id":4,"status":"weird","text":"b"},{"nope":1}]}\n```',
    )
    expect(result).toEqual({
      blocked: null,
      summary: 'S',
      replies: [
        { id: 3, status: 'done', text: 'a' },
        { id: 4, status: 'answered', text: 'b' },
      ],
    })
  })
})

describe('comment threads', () => {
  const comment = (id: number, text: string, createdAt: string, replyTo?: number) => ({
    id,
    sectionId: 's1',
    path: 'a.go',
    lineKey: 'k1',
    lineLabel: 'line 2',
    excerpt: 'x',
    text,
    createdAt,
    ...(replyTo === undefined ? {} : { replyTo }),
  })
  const cycle = (number: number, patch: Partial<ReviewCycle>): ReviewCycle => ({
    number,
    headSha: 'abc',
    startedAt: '',
    sections: null,
    lineKeys: {},
    comments: [],
    sentAt: null,
    finishedAt: null,
    summary: null,
    replies: [],
    ...patch,
  })
  const answered = cycle(1, {
    comments: [comment(1, 'rename and why?', '2026-01-01T10:00:00Z'), comment(2, 'drop this', '2026-01-01T10:01:00Z')],
    sentAt: '2026-01-01T11:00:00Z',
    finishedAt: '2026-01-01T11:30:00Z',
    replies: [
      { id: 1, status: 'partly', text: 'Renamed. Kept X because…' },
      { id: 2, status: 'fixed' as never, text: 'Done.' },
    ],
  })

  it('shows an unsent comment as pending and editable', () => {
    const [thread] = buildThreads({ ...emptyReview(), cycles: [cycle(1, { comments: [comment(1, 'hm', 't1')] })] })
    expect(thread).toMatchObject({ id: 1, status: 'pending', sent: false, path: 'a.go', lineKey: 'k1' })
    expect(thread.messages).toEqual([{ role: 'me', text: 'hm', at: 't1', pendingCommentId: 1 }])
  })

  it('is working while the cycle is sent but not answered', () => {
    const [thread] = buildThreads({ ...emptyReview(), cycles: [cycle(1, { comments: [comment(1, 'hm', 't1')], sentAt: 't2' })] })
    expect(thread.status).toBe('working')
    expect(thread.sent).toBe(true)
  })

  it('pairs each comment with its reply and maps old statuses', () => {
    const threads = buildThreads({ ...emptyReview(), cycles: [answered] })
    expect(threads.map((thread) => thread.status)).toEqual(['partly', 'done'])
    expect(threads[0].messages.map((message) => [message.role, message.status])).toEqual([
      ['me', undefined],
      ['claude', 'partly'],
    ])
  })

  it('keeps ask-now answers and queued follow-ups in the same thread, in time order', () => {
    const state: ReviewState = {
      ...emptyReview(),
      cycles: [answered, cycle(2, { comments: [comment(5, 'then do Y', '2026-01-02T09:00:00Z', 1)] })],
      commentChats: {
        '1': [
          { role: 'me', text: 'why keep X?', at: '2026-01-01T12:00:00Z' },
          { role: 'claude', text: 'callers need it', at: '2026-01-01T12:01:00Z' },
        ],
      },
    }
    const threads = buildThreads(state)
    expect(threads.map((thread) => thread.id)).toEqual([1, 2])
    expect(threads[0].messages.map((message) => message.text)).toEqual([
      'rename and why?',
      'Renamed. Kept X because…',
      'why keep X?',
      'callers need it',
      'then do Y',
    ])
    expect(threads[0]).toMatchObject({ status: 'pending', lastCycle: 2, cycle: 1 })
    expect(threads[0].messages[4].pendingCommentId).toBe(5)
    expect(transcriptOf(threads[0])).toBe(
      'Me: rename and why?\nYou: Renamed. Kept X because…\nMe: why keep X?\nYou: callers need it',
    )
  })

  it('takes the status of the latest reply once the follow-up is answered', () => {
    const state: ReviewState = {
      ...emptyReview(),
      cycles: [
        answered,
        cycle(2, {
          comments: [comment(5, 'then do Y', '2026-01-02T09:00:00Z', 1)],
          sentAt: '2026-01-02T10:00:00Z',
          finishedAt: '2026-01-02T10:30:00Z',
          replies: [{ id: 5, status: 'done', text: 'Done.' }],
        }),
      ],
    }
    expect(buildThreads(state)[0].status).toBe('done')
  })

  it('lists what Claude asks and what it left as is, and counts an ask as open until I write an answer', () => {
    const asked = cycle(1, {
      comments: [comment(1, 'drop this', 't1'), comment(2, 'rename', 't2'), comment(3, 'why?', 't3')],
      sentAt: 't4',
      finishedAt: 't5',
      replies: [
        { id: 1, status: 'question', text: 'Drop the test too?' },
        { id: 2, status: 'done', text: 'Renamed.' },
        { id: 3, status: 'answered', text: 'Needed as is.' },
      ],
    })
    const state = { ...emptyReview(), cycles: [asked] }
    const read = repliesToRead(buildThreads(state), 1)
    expect(read.asks.map((row) => [row.thread.id, row.asked, row.reply.text])).toEqual([[1, 'drop this', 'Drop the test too?']])
    expect(read.leftAsIs.map((row) => row.thread.id)).toEqual([3])
    expect(openAsks(state)).toBe(1)
    const withAnswer = { ...state, cycles: [asked, cycle(2, { comments: [{ ...comment(4, 'yes, both', 't6'), replyTo: 1 }] })] }
    const after = repliesToRead(buildThreads(withAnswer), 1)
    expect(after.asks[0].pending.map((message) => message.text)).toEqual(['yes, both'])
    expect(openAsks(withAnswer)).toBe(0)
    expect(repliesToRead(buildThreads(state), 2).leftAsIs).toEqual([])
    const sent = { ...state, cycles: [asked, cycle(2, { comments: [{ ...comment(4, 'yes, both', 't6'), replyTo: 1 }], sentAt: 't7' })] }
    expect(repliesToRead(buildThreads(sent), 1).asks).toEqual([])
    expect(openAsks(sent)).toBe(0)
    const askedAgain = { ...sent, cycles: [asked, { ...sent.cycles[1], finishedAt: 't8', replies: [{ id: 4, status: 'question' as const, text: 'Which test?' }] }] }
    expect(openAsks(askedAgain)).toBe(1)
  })

  it('collapses done threads only once a newer cycle exists', () => {
    const [partly, done] = buildThreads({ ...emptyReview(), cycles: [answered] })
    expect(collapsesByDefault(done, 1)).toBe(false)
    expect(collapsesByDefault(done, 2)).toBe(true)
    expect(collapsesByDefault(partly, 2)).toBe(false)
  })

  it('makes a one-line preview without markdown marks', () => {
    expect(previewOf('**Done.**\n\nUsed `Row`')).toBe('Done. Used Row')
    expect(previewOf('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`)
  })
})

describe('console transcript', () => {
  const pr = { repo: 'o/r', number: 7, title: 'T', baseRef: 'master', headRef: 'feat/x', headSha: 'abc123', worktree: '/w/x' }

  it('labels the prompts this app sends', () => {
    expect(labelPrompt(orderPrompt(pr, pendingFiles(diffs, {}), 2, 'RULES'))).toBe('Prepare the review · round 2')
    expect(labelPrompt(reviewPrompt(pr, [], 3, 'R'))).toBe('Review sent · round 3')
    expect(labelPrompt(explainPrompt(pr, { title: 'Build', why: '' }, 'a.go', []))).toBe('Explain request · Build')
    expect(labelPrompt(fieldsPrompt(pr, 'Thing', [], []))).toBe('Fields request · Thing')
    expect(labelPrompt(askPrompt(pr, 'a.go', 'line 2', [], 'why?'))).toBe('Question · a.go line 2')
    expect(labelPrompt(followUpPrompt('a.go', 'line 2', 'and?'))).toBe('Follow-up question · a.go line 2')
    expect(labelPrompt(commentFollowUpPrompt(pr, { id: 3, path: 'a.go', lineLabel: 'line 2', excerpt: '' }, 'Me: x', 'sure?'))).toBe(
      'Follow-up on comment #3',
    )
    expect(labelPrompt('hello there')).toBeNull()
  })

  it('groups tool calls, folds app prompts and long messages, and keeps the question visible', () => {
    const items = toConsoleItems([
      { role: 'user', text: askPrompt(pr, 'a.go', 'line 2', [], 'why upper case?'), at: 't1' },
      { role: 'tool', text: 'Read a.go', at: 't2' },
      { role: 'tool', text: 'Bash git log', at: 't3' },
      { role: 'assistant', text: 'Because.', at: 't4' },
      { role: 'user', text: 'thanks', at: 't5' },
      { role: 'user', text: 'y'.repeat(700), at: 't6' },
      { role: 'summary', text: 'S', at: 't7' },
      { role: 'note', text: '<x>', at: 't8' },
    ])
    expect(items.map((item) => item.type)).toEqual(['user', 'tools', 'assistant', 'user', 'user', 'note', 'note'])
    expect(items[0]).toMatchObject({ label: 'Question · a.go line 2', gist: 'why upper case?', folded: true })
    expect(items[1]).toMatchObject({ lines: ['Read a.go', 'Bash git log'] })
    expect(items[3]).toMatchObject({ label: null, folded: false })
    expect(items[4]).toMatchObject({ label: null, folded: true })
    expect(items[5]).toMatchObject({ label: 'Earlier conversation was summarized' })
  })
})

describe('feedback report', () => {
  it('puts tool notes first, then each order with its steps, comments and replies', () => {
    const state: ReviewState = {
      ...emptyReview(),
      cycles: [
        {
          number: 1,
          headSha: 'abcdef123456',
          startedAt: 't0',
          sections: [
            { id: 's1', parentId: null, title: 'Build', why: 'builds prices', changedSinceLastCycle: false, keys: { 'pkg/a.go': ['k1', 'k2'] } },
            { id: 's2', parentId: 's1', title: 'helper', why: '', kind: 'approval', changedSinceLastCycle: false, keys: { 'pkg/b.go': ['k3'] } },
            { id: 's0', parentId: null, title: 'Old overview', why: '', kind: 'orientation', changedSinceLastCycle: false, keys: {} },
          ],
          lineKeys: {},
          comments: [{ id: 3, sectionId: 's1', path: 'pkg/a.go', lineKey: 'k1', lineLabel: 'line 4', excerpt: 'x', text: 'rename it', createdAt: 't1' }],
          sentAt: 't2',
          finishedAt: 't3',
          summary: 'Renamed.',
          replies: [{ id: 3, status: 'done', text: 'Done.' }],
        },
      ],
      toolNotes: [{ id: 9, cycle: 1, sectionId: 's2', sectionTitle: 'helper', step: 2, of: 2, text: 'this step\nis too small', createdAt: 't4' }],
      questions: [{ id: 5, path: 'pkg/a.go', lineKey: 'k2', lineLabel: 'line 5', excerpt: '', messages: [{ role: 'me', text: 'why nil?', at: 't' }, { role: 'claude', text: 'because', at: 't' }] }],
    }
    const log = [
      { id: 'r1', pr: 'o/r#7', cycle: 1, reason: 'First order', typesFirst: true, headSha: 'abc', sessionId: 's', pendingFiles: 2, pendingLines: 3, startedAt: 't0', status: 'done' as const, durationMs: 184000, sections: 2, unsortedLines: 0 },
      { id: 'r2', pr: 'o/other#1', cycle: 1, reason: 'x', typesFirst: false, headSha: 'abc', sessionId: 's', pendingFiles: 1, pendingLines: 1, startedAt: 't0', status: 'done' as const },
    ]
    const report = feedbackReport('o/r#7', state, log)
    expect(report).toContain('# Review-tool feedback for o/r#7')
    expect(report).toContain('skills/review-order/SKILL.md')
    expect(report).toContain('### Note #9 — cycle 1, step 2 of 2: helper\n> this step\n> is too small')
    expect(report).toContain('- cycle 1, t0: done, took 3:04, 3 lines in 2 files → 2 steps, 0 unsorted lines, types-approve-last on. Reason: First order')
    expect(report).not.toContain('o/other')
    expect(report).toContain('- 1. **Build** — 2 lines in a.go — 1 review comment\n  what: builds prices')
    expect(report).toContain('  what: builds prices\n  way in: not given')
    expect(report).not.toContain('    way in:')
    expect(report).toContain('  - 2. **helper** [approval] — 1 lines in b.go\n    TOOL NOTE #9: this step is too small')
    expect(report).not.toContain('Old overview')
    expect(report).toContain('#### Comment #3 — pkg/a.go line 4\n> rename it\n\nReply [done]:\n> Done.')
    expect(report).toContain('- pkg/a.go line 5: why nil?')
    expect(report.indexOf('## Tool notes (1)')).toBeLessThan(report.indexOf('## Cycle 1'))
  })
})

describe('explain tab news', () => {
  const base = { awaited: true, running: false, known: true, hasPage: true, failed: false }
  it('says ready only for a run the user has not looked at yet', async () => {
    const { explainNews } = await import('./useExplain')
    expect(explainNews(base)).toBe('ready')
    expect(explainNews({ ...base, awaited: false })).toBeNull()
    expect(explainNews({ ...base, running: true })).toBeNull()
    expect(explainNews({ ...base, known: false })).toBeNull()
    expect(explainNews({ ...base, hasPage: false })).toBeNull()
    expect(explainNews({ ...base, failed: true })).toBe('failed')
  })
})

describe('text sizes', () => {
  it('falls back to 100% and keeps saved sizes inside the allowed range', () => {
    expect(readTextSizes(undefined)).toEqual({ all: 100, code: 100, comments: 100, console: 100, side: 100, popup: 100, explain: 100 })
    expect(readTextSizes({ all: 112, code: 999, console: 'big', side: 10 })).toEqual({ all: 110, code: 200, comments: 100, console: 100, side: 70, popup: 100, explain: 100 })
  })
})
