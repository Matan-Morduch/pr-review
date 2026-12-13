import { type Checks, doubt, type Proof, type PrText } from '../mechanical'

const HEADER = /^\s*(?:\/\/|#|\/?\*+|--|;|<!--)?\s*(?:Code generated .* DO NOT EDIT\.?|@generated\b|This file (?:is|was) (?:automatically |auto-?)generated\b)/im
const HEADER_LINES = 20

export const isGenerated = (source: string | null): boolean => source !== null && HEADER.test(source.split('\n').slice(0, HEADER_LINES).join('\n'))

// A header is only a claim: somebody can edit a generated file by hand.
export const proveGenerated = (paths: readonly string[], pr: PrText, checks: Checks): Proof => {
  if (!paths.every((path) => isGenerated(pr.get(path)?.source ?? null))) return doubt('')
  const unchecked = paths.filter((path) => !checks.regenerated?.has(path))
  return unchecked.length === 0 ? { proven: true, kind: 'generated', note: 'Generated code, the generator writes the same' } : doubt('It is marked as generated, but nobody ran the generator to compare.')
}
