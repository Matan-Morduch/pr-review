import type { DiffLine, ParsedDiff } from '../lib/diff'
import { WHOLE_FILE_KEY } from '../lib/viewed'
import { proveGenerated } from './review/generated'
import { proveMove, proveWholeMove } from './review/move'
import { proveRename } from './review/rename'
import { type Language, languageOf, type Token, tokensOf } from './review/tokens'

export type FoldKind = 'rename' | 'move' | 'generated'
export const FOLD_LABEL: Record<FoldKind, string> = { rename: 'rename', move: 'move', generated: 'generated code' }

export interface ChangedFile {
  path: string
  previousPath?: string | null
  status?: string
  diff: ParsedDiff
  /** The file at the head commit, empty for a removed file. Null when it could not be read. */
  source: string | null
}

export interface Rename {
  from: string
  to: string
}

export interface Checks {
  /** `from>to`: whether the whole repo was searched and the new name is new and the old name is gone. */
  names?: Readonly<Record<string, boolean>>
  /** Files a regeneration wrote again to exactly the same content. */
  regenerated?: ReadonlySet<string>
}

export type Proof = { proven: true; kind: FoldKind; note: string } | { proven: false; why: string; needs?: Rename[] }
export type StepKeys = Readonly<Record<string, readonly string[]>>

export const UNEVEN = 'Lines were added or removed, not only renamed.'

export const renameKey = ({ from, to }: Rename) => `${from}>${to}`
export const doubt = (why: string, needs?: Rename[]): Proof => ({ proven: false, why, ...(needs && needs.length > 0 ? { needs } : {}) })

/** One file of the PR, before and after, read once for all its steps. */
export interface PrFile extends ChangedFile {
  language: Language | null
  before: string | null
  oldTokens: Token[] | null
  newTokens: Token[] | null
}
export type PrText = ReadonlyMap<string, PrFile>

const HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/

/** Undoes the diff. Null when the source is not the one the diff was made from. */
export const sourceBefore = (diff: ParsedDiff, source: string): string | null => {
  const lines = source.split('\n')
  const before: string[] = []
  let at = 1
  for (const hunk of diff.hunks) {
    const header = HEADER.exec(hunk.header)
    if (!header) return null
    const start = Number(header[1]) + (header[2] === '0' ? 1 : 0)
    if (start < at || start > lines.length + 1) return null
    before.push(...lines.slice(at - 1, start - 1))
    at = start
    for (const line of hunk.lines) {
      if (line.kind !== 'add') {
        if (line.oldNo !== before.length + 1) return null
        before.push(line.text)
      }
      if (line.kind === 'del') continue
      if (line.newNo !== at || lines[at - 1] !== line.text) return null
      at++
    }
  }
  return [...before, ...lines.slice(at - 1)].join('\n')
}

export const readPr = (files: readonly ChangedFile[]): PrText =>
  new Map(
    files.map((file): [string, PrFile] => {
      const language = languageOf(file.path)
      const before = file.source === null ? null : sourceBefore(file.diff, file.source)
      const read = language !== null && file.source !== null && before !== null && (!file.previousPath || languageOf(file.previousPath) === language)
      return [file.path, { ...file, language, before, oldTokens: read ? tokensOf(before, language) : null, newTokens: read ? tokensOf(file.source ?? '', language) : null }]
    }),
  )

export const changesOf = (diff: ParsedDiff): DiffLine[] => diff.lines.filter((line) => line.kind !== 'ctx')

/** Whether a step only does what Claude says: nothing is proven when there is any doubt. */
export const proveStep = (keys: StepKeys, pr: PrText, checks: Checks = {}): Proof => {
  const paths = Object.keys(keys)
  if (paths.length === 0) return doubt('It holds no lines.')
  const missing = paths.find((path) => !pr.has(path))
  if (missing) return doubt(`${missing} is not in the diff.`)
  const whole = paths.filter((path) => keys[path].includes(WHOLE_FILE_KEY))
  if (whole.length > 0) return whole.length === paths.length ? proveWholeMove(whole, pr) : doubt('It mixes whole files with single lines.')
  const generated = proveGenerated(paths, pr, checks)
  if (generated.proven || generated.why !== '') return generated
  const rename = proveRename(keys, pr, checks)
  if (rename.proven) return rename
  const move = proveMove(keys, pr)
  return move.proven || (rename.why === UNEVEN && move.why !== '') ? move : rename
}
