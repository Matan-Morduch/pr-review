import type { DiffLine, ParsedDiff } from '../../lib/diff'
import { type Checks, doubt, type PrFile, type Proof, type PrText, type Rename, renameKey, type StepKeys, UNEVEN } from '../mechanical'
import { type Code, declares, doubtAt, isExportedAt, namesIn, placesOf, type Scope } from './declarations'
import { mayHoldTags, type Token } from './tokens'

interface Pair {
  before: DiffLine
  after: DiffLine
}
interface Changed extends Rename {
  oldAt: number
  newAt: number
}

const blocksOf = (diff: ParsedDiff): DiffLine[][] =>
  diff.hunks.flatMap((hunk) => {
    const blocks: DiffLine[][] = []
    let open: DiffLine[] | null = null
    for (const line of hunk.lines) {
      if (line.kind === 'ctx') open = null
      else if (open) open.push(line)
      else blocks.push((open = [line]))
    }
    return blocks
  })

const pairsOf = (block: DiffLine[]): Pair[] | null => {
  const removed = block.filter((line) => line.kind === 'del')
  const added = block.filter((line) => line.kind === 'add')
  return removed.length === added.length ? removed.map((before, at) => ({ before, after: added[at] })) : null
}

const lineIndexes = new WeakMap<readonly Token[], Map<number, number[]>>()
const onLine = (tokens: readonly Token[], line: number): number[] => {
  const index = lineIndexes.get(tokens) ?? new Map<number, number[]>()
  if (!lineIndexes.has(tokens)) {
    for (const [at, token] of tokens.entries()) for (let number = token.line; number <= token.endLine; number++) index.set(number, [...(index.get(number) ?? []), at])
    lineIndexes.set(tokens, index)
  }
  return index.get(line) ?? []
}

// The names that differ between two lines, or why the lines differ in more than names.
const changedNames = (file: PrFile, { before, after }: Pair): Changed[] | string => {
  const oldTokens = file.oldTokens ?? []
  const newTokens = file.newTokens ?? []
  const left = onLine(oldTokens, before.oldNo ?? 0)
  const right = onLine(newTokens, after.newNo ?? 0)
  if (left.length !== right.length) return 'A line changed in more than its names.'
  const changed: Changed[] = []
  for (const [at, oldAt] of left.entries()) {
    const newAt = right[at]
    const was = oldTokens[oldAt]
    const is = newTokens[newAt]
    if (was.kind !== is.kind) return `\`${was.text}\` became \`${is.text}\`, which is not a rename.`
    if (at > 0 && was.spaced !== is.spaced) return 'The spacing between words changed, which may change the meaning.'
    if (was.kind === 'name') changed.push({ from: was.text, to: is.text, oldAt, newAt })
    else if (was.text !== is.text) return was.kind === 'comment' ? 'A comment changed.' : was.kind === 'string' ? 'A text in the code changed.' : was.kind === 'number' ? 'A number changed.' : `\`${was.text}\` became \`${is.text}\`.`
  }
  return changed
}

const codeOf = (file: PrFile, tokens: readonly Token[]): Code => ({ tokens, language: file.language ?? 'script', tags: mayHoldTags(file.path) })

// Names a framework, a runtime or a test runner looks for. Renaming one changes what runs.
const LOOKED_UP = new Set(
  'main init String GoString Error Unwrap Is As Format Scan Value Read Write Close Len Less Swap Reset ServeHTTP RoundTrip MarshalJSON UnmarshalJSON MarshalText UnmarshalText MarshalBinary UnmarshalBinary MarshalYAML UnmarshalYAML default handler config middleware loader action metadata generateMetadata getServerSideProps getStaticProps getStaticPaths generateStaticParams revalidate dynamic runtime GET POST PUT PATCH DELETE HEAD OPTIONS setup teardown constructor toString toJSON valueOf then require module exports arguments'.split(' '),
)
const TEST_NAME = /^(?:Test|Benchmark|Fuzz|Example)/
const firstKind = (name: string) => (/^\p{Lu}/u.test(name) ? 'upper' : /^\p{Ll}/u.test(name) ? 'lower' : name[0])

const namesDoubt = ({ from, to }: Rename): string | null => {
  if (LOOKED_UP.has(from) || LOOKED_UP.has(to)) return `\`${LOOKED_UP.has(from) ? from : to}\` is a name other code looks for.`
  if (firstKind(from) !== firstKind(to)) return `\`${from}\` and \`${to}\` start differently, which can change who sees the name.`
  if (TEST_NAME.test(from) !== TEST_NAME.test(to)) return `\`${from}\` became \`${to}\`, which can change whether a test runs.`
  return null
}

interface Declared {
  scope: Scope
  path: string
}

// Every rename the PR makes anywhere, so one step cannot be judged against a rename that differs elsewhere.
const renamesOfPr = (pr: PrText): { renames: Map<string, Set<string>>; reversed: Map<string, Set<string>>; declared: Map<string, Declared[]> } => {
  const renames = new Map<string, Set<string>>()
  const reversed = new Map<string, Set<string>>()
  const declared = new Map<string, Declared[]>()
  const put = (map: Map<string, Set<string>>, key: string, value: string) => map.set(key, (map.get(key) ?? new Set()).add(value))
  for (const file of pr.values()) {
    if (!file.oldTokens || !file.newTokens) continue
    const before = codeOf(file, file.oldTokens)
    const after = codeOf(file, file.newTokens)
    for (const pair of blocksOf(file.diff).flatMap((block) => pairsOf(block) ?? [])) {
      const changed = changedNames(file, pair)
      if (typeof changed === 'string') continue
      for (const { from, to, oldAt, newAt } of changed) {
        put(renames, from, to)
        put(reversed, to, from)
        if (from === to) continue
        const scope = declares(before, oldAt)
        if (scope !== null && scope === declares(after, newAt)) declared.set(renameKey({ from, to }), [...(declared.get(renameKey({ from, to })) ?? []), { scope, path: file.path }])
      }
    }
  }
  return { renames, reversed, declared }
}

const known = new WeakMap<PrText, ReturnType<typeof renamesOfPr>>()
const renamesIn = (pr: PrText) => {
  const found = known.get(pr) ?? renamesOfPr(pr)
  known.set(pr, found)
  return found
}

const declarationsOf = (file: PrFile, tokens: readonly Token[], name: string): number => {
  const code = codeOf(file, tokens)
  return placesOf(tokens, name).filter((at) => declares(code, at) === 'shared').length
}

const word = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/\$/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'u')

const placesDoubt = (file: PrFile, { from, to }: Rename, local: boolean): string | null => {
  const oldTokens = file.oldTokens ?? []
  const newTokens = file.newTokens ?? []
  if (namesIn(oldTokens).has(to)) return `\`${to}\` was already a name in ${file.path}, so it may now mean something else.`
  if (namesIn(newTokens).has(from)) return `\`${from}\` is still used in ${file.path}, so only a part was renamed.`
  for (const [tokens, name] of [[oldTokens, from], [newTokens, to]] as const) {
    const code = codeOf(file, tokens)
    for (const at of placesOf(tokens, name)) {
      const found = doubtAt(code, at, local)
      if (found) return `\`${name}\`: ${found}.`
    }
  }
  return null
}

const isLocalTo = (file: PrFile, { from, to }: Rename, declared: readonly Declared[]): boolean => {
  if (!declared.some((found) => found.path === file.path && found.scope === 'local')) return false
  const tokens = file.oldTokens ?? []
  const after = file.newTokens ?? []
  return ![...placesOf(tokens, from).map((at) => [codeOf(file, tokens), at] as const), ...placesOf(after, to).map((at) => [codeOf(file, after), at] as const)].some(([code, at]) => isExportedAt(code, at) || declares(code, at) === 'shared')
}

export const proveRename = (keys: StepKeys, pr: PrText, checks: Checks): Proof => {
  const inStep: { file: PrFile; rename: Rename }[] = []
  let lines = 0
  for (const [path, wanted] of Object.entries(keys)) {
    const file = pr.get(path)
    if (!file?.language) return doubt(`${path} is not code this check can read.`)
    if (file.source === null) return doubt(`${path} could not be read.`)
    if (!file.oldTokens || !file.newTokens) return doubt(`${path} has text this check cannot read with certainty.`)
    const own = new Set(wanted)
    for (const block of blocksOf(file.diff)) {
      if (!block.some((line) => own.has(line.key))) continue
      const pairs = pairsOf(block)
      if (!pairs) return doubt(UNEVEN)
      for (const pair of pairs) {
        if (own.has(pair.before.key) !== own.has(pair.after.key)) return doubt('Only one half of a changed line is in this step.')
        if (!own.has(pair.after.key)) continue
        const changed = changedNames(file, pair)
        if (typeof changed === 'string') return doubt(changed)
        lines++
        inStep.push(...changed.map((rename) => ({ file, rename })))
      }
    }
  }
  const { renames, reversed, declared } = renamesIn(pr)
  const real = new Map<string, { rename: Rename; files: Set<PrFile> }>()
  for (const { file, rename } of inStep) {
    if ((renames.get(rename.from)?.size ?? 0) > 1) return doubt(`\`${rename.from}\` became different names in different places.`)
    if ((reversed.get(rename.to)?.size ?? 0) > 1) return doubt(`Two names became \`${rename.to}\`.`)
    if (rename.from === rename.to) continue
    const entry = real.get(renameKey(rename)) ?? { rename: { from: rename.from, to: rename.to }, files: new Set<PrFile>() }
    entry.files.add(file)
    real.set(renameKey(rename), entry)
  }
  if (lines === 0 || real.size === 0) return doubt('Nothing was renamed in it.')

  const needs: Rename[] = []
  for (const [key, { rename, files }] of real) {
    const odd = namesDoubt(rename)
    if (odd) return doubt(odd)
    const found = declared.get(key) ?? []
    const shared = [...files].filter((file) => !isLocalTo(file, rename, found))
    for (const file of files) {
      const why = placesDoubt(file, rename, !shared.includes(file))
      if (why) return doubt(why)
    }
    if (shared.length === 0) continue
    const declarations = found.filter((entry) => entry.scope === 'shared').length
    if (declarations === 0) return doubt(`This PR does not rename where \`${rename.from}\` is declared, so \`${rename.to}\` may be something else.`)
    for (const file of pr.values()) {
      if (files.has(file)) continue
      const named = file.diff.lines.some((line) => word(rename.from).test(line.text) || word(rename.to).test(line.text))
      if (!file.oldTokens || !file.newTokens) {
        if (named) return doubt(`\`${rename.from}\` is also in ${file.path}, which this check cannot read.`)
        continue
      }
      const why = placesDoubt(file, rename, false)
      if (why) return doubt(why)
    }
    const all = [...pr.values()]
    const before = all.reduce((sum, file) => sum + declarationsOf(file, file.oldTokens ?? [], rename.from), 0)
    const after = all.reduce((sum, file) => sum + declarationsOf(file, file.newTokens ?? [], rename.to), 0)
    if (before !== declarations || after !== declarations) return doubt(`\`${rename.from}\` or \`${rename.to}\` is declared in more places than were renamed.`)
    const searched = checks.names?.[key]
    if (searched === false) return doubt(`\`${rename.from}\` is still used somewhere in the repo, or \`${rename.to}\` was there before.`)
    if (searched === undefined) needs.push(rename)
  }
  if (needs.length > 0) return doubt(`The repo was not searched for ${needs.map(({ from }) => `\`${from}\``).join(', ')}, so other uses may be left.`, needs)
  return { proven: true, kind: 'rename', note: [...real.values()].map(({ rename }) => `${rename.from} → ${rename.to}`).join(', ') }
}
