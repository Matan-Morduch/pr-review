import { type Rename, renameKey } from '../src/factory/mechanical.ts'
import { runRemoteNode } from './vm.ts'

// Read-only: is the new name new at the base, and the old one gone at the head? Anything unclear is left out of the answer.
export const SEARCH_SCRIPT = String.raw`
const { spawnSync } = require('child_process')
const git = (...args) => {
  const { status, stdout } = spawnSync('git', ['-C', INPUT.path, ...args], { encoding: 'utf8', timeout: 25000, maxBuffer: 32 * 1024 * 1024 })
  return { status, out: (stdout || '').trim() }
}
// 0: found something, 1: found nothing, anything else: the search itself did not work.
const foundAt = (sha, names) => {
  const { status, out } = git('grep', '-h', '-o', '-w', '-F', ...names.flatMap((name) => ['-e', name]), sha)
  return status === 0 ? new Set(out.split('\n')) : status === 1 ? new Set() : null
}
const answer = {}
const base = git('merge-base', 'origin/' + INPUT.base, INPUT.head)
if (base.status === 0 && /^[0-9a-f]{40}$/.test(base.out)) {
  const before = foundAt(base.out, INPUT.names.map((name) => name.to))
  const after = foundAt(INPUT.head, INPUT.names.map((name) => name.from))
  if (before && after) for (const { from, to } of INPUT.names) answer[from + '>' + to] = !before.has(to) && !after.has(from)
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify(answer))
`

const NAME = /^[A-Za-z_$][\w$]*$/
const MAX_NAMES = 40
const SEARCH_WAIT_MS = 60_000

export const searchNames = async (place: { path: string; base: string; head: string }, names: readonly Rename[], host: string): Promise<Record<string, boolean>> => {
  const asked = names.filter(({ from, to }) => NAME.test(from) && NAME.test(to)).slice(0, MAX_NAMES)
  if (asked.length === 0) return {}
  const found = await runRemoteNode<Record<string, boolean>>(SEARCH_SCRIPT, { ...place, names: asked }, host, SEARCH_WAIT_MS)
  return Object.fromEntries(asked.flatMap((name) => (typeof found[renameKey(name)] === 'boolean' ? [[renameKey(name), found[renameKey(name)]]] : [])))
}
