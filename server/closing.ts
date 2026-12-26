import { registeredFlags } from '../src/work/closing.ts'
import { machineOfProject } from './machines.ts'
import { HttpError } from './store.ts'
import { repoRoot, runRemoteNode } from './vm.ts'

const FLAG_CACHE_MS = 10 * 60_000
const flagCache = new Map<string, { at: number; inCode: boolean }>()

const FLAGS_ON_MASTER = String.raw`
const { execFileSync } = require('child_process')
const git = (...args) => execFileSync('git', ['-C', INPUT.root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
try { git('fetch', '-q', 'origin', 'master') } catch (error) {}
const found = {}
for (const name of INPUT.names) {
  try { found[name] = git('grep', '-l', '-w', '-F', name, 'origin/master', '--', '.', ':!*.md').split('\n').filter(Boolean).map((line) => line.replace(/^origin\/master:/, '')).slice(0, 50) } catch (error) { found[name] = [] }
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ found }))
`

export const flagsInCode = async (ticket: string, repo: string, names: string[]): Promise<Record<string, boolean>> => {
  const fresh = names.filter((name) => (flagCache.get(name)?.at ?? 0) > Date.now() - FLAG_CACHE_MS)
  const missing = names.filter((name) => !fresh.includes(name))
  if (missing.length > 0) {
    const machine = await machineOfProject(ticket)
    const root = (await repoRoot(repo, machine.host)).root
    if (!root) throw new HttpError(409, `The code of ${repo} is not on ${machine.name}, so the app cannot look for the flag`)
    const { found } = await runRemoteNode<{ found: Record<string, string[]> }>(FLAGS_ON_MASTER, { root, names: missing }, machine.host, 120_000)
    const registered = registeredFlags(Object.fromEntries(missing.map((name) => [name, found[name] ?? []])))
    for (const name of missing) flagCache.set(name, { at: Date.now(), inCode: registered[name] === true })
  }
  return Object.fromEntries(names.map((name) => [name, flagCache.get(name)?.inCode === true]))
}
