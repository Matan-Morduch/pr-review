import path from 'node:path'
import { awayAfter, isDue, type LookAnswer, type MachineSkills, skillsAfter, TEAM_LIST } from '../src/hub/teamSkills.ts'
import { allMachines } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { runRemoteNode } from './vm.ts'

const FILE = path.join(DATA_DIR, 'team-skills.json')
const TICK_MS = 10 * 60_000
const UPDATE_MS = 5 * 60_000

type Stored = Record<string, MachineSkills>
type Machine = Awaited<ReturnType<typeof allMachines>>[number]

const read = async (): Promise<Stored> => ((await readJson(FILE)) as { machines?: Stored } | null)?.machines ?? {}

// Claude's own commands do the work. An update writes a new folder beside the old one, so a session that runs keeps what it has.
// Only plugins of the whole machine, from the team's list or a list that is set to update by itself: a list you keep as it is stays so.
const UPDATE_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
const home = path.join(os.homedir(), '.claude', 'plugins')
const json = (name) => { try { return JSON.parse(fs.readFileSync(path.join(home, name), 'utf8')) } catch { return {} } }
const lists = Object.entries(json('known_marketplaces.json')).filter(([name, list]) => list.autoUpdate === true || (name === INPUT.list && list.autoUpdate !== false)).map(([name]) => name)
const versions = () => Object.fromEntries(Object.entries(json('installed_plugins.json').plugins ?? {}).flatMap(([id, places]) => {
  const mine = lists.includes(id.split('@')[1]) && places.find((place) => place.scope === 'user')
  return mine ? [[id, String(mine.version)]] : []
}))
const claude = (...args) => {
  const done = cp.spawnSync('claude', ['plugin', ...args], { encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  if (done.error) return done.error.code === 'ENOENT' ? 'claude is not installed there' : done.error.message
  return done.status === 0 ? null : (done.stderr || done.stdout || 'it failed').trim().slice(-200)
}
const before = versions()
const problems = []
for (const list of lists) {
  const ids = Object.keys(before).filter((id) => id.split('@')[1] === list)
  if (ids.length === 0) continue
  const failed = claude('marketplace', 'update', list)
  if (failed) { problems.push(list + ': ' + failed); continue }
  for (const id of ids) {
    const problem = claude('update', id, '--scope', 'user')
    if (problem) problems.push(id.split('@')[0] + ': ' + problem)
  }
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ before, after: versions(), problem: problems.length > 0 ? problems.join(' · ') : null }))
`

const lookAt = async (machine: Machine): Promise<(known: MachineSkills | undefined) => MachineSkills> => {
  try {
    const answer = await runRemoteNode<LookAnswer>(UPDATE_SCRIPT, { list: TEAM_LIST }, machine.host, UPDATE_MS)
    return (known) => skillsAfter(known, answer, new Date().toISOString())
  } catch (error) {
    return (known) => awayAfter(known, error instanceof Error ? error.message : String(error), new Date().toISOString())
  }
}

let writing: Promise<unknown> = Promise.resolve()
const keep = (id: string, next: (known: MachineSkills | undefined) => MachineSkills): Promise<void> => {
  const done = writing.then(async () => {
    const before = await read()
    await writeJson(FILE, { machines: { ...before, [id]: next(before[id]) } })
  })
  writing = done.catch(() => undefined)
  return done
}

const looking = new Map<string, Promise<void>>()

// One look per machine at a time. A machine that sleeps does not hold up the others.
const look = (machine: Machine): Promise<void> => {
  const going = looking.get(machine.id)
  if (going) return going
  const started = lookAt(machine)
    .then((next) => keep(machine.id, next))
    .finally(() => looking.delete(machine.id))
  looking.set(machine.id, started)
  return started
}

export const loadTeamSkills = async () => {
  const [machines, stored] = await Promise.all([allMachines(), read()])
  return { machines: machines.map(({ id, name }) => ({ id, name, skills: stored[id] })) }
}

export const updateTeamSkills = async () => {
  await Promise.all((await allMachines()).map(look))
  return loadTeamSkills()
}

const tick = async (): Promise<void> => {
  const [machines, stored] = await Promise.all([allMachines(), read()])
  await Promise.all(machines.filter((machine) => isDue(stored[machine.id], Date.now())).map(look))
}

registerTimer({ name: 'team-skills', label: 'New versions of the team’s Claude skills', everyMs: TICK_MS, safety: 'outward', run: tick })

export const teamSkillsRoute = async (method: string, body: () => Promise<unknown>): Promise<unknown> => {
  if (method === 'GET') return loadTeamSkills()
  if (method !== 'POST') throw new HttpError(404, 'Not found')
  await body()
  return updateTeamSkills()
}
