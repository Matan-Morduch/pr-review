import { allPass, factsFrom, lookFrom, SETUP_REPAIRS, type SetupCheck, setupChecks, type SetupLook } from '../src/deploy/setupChecks.ts'
import { type DeploySettings, settingsFrom } from '../src/deploy/deployState.ts'
import { runRemote } from './deployRemote.ts'
import { SETUP_SCRIPT, type SetupInput } from './deploySetupRemote.ts'
import { allMachines, type Machine } from './machines.ts'
import { HttpError } from './store.ts'
import { vmStatus } from './vm.ts'

const LOOK_TIMEOUT_MS = 60_000
const CLONE_TIMEOUT_MS = 11 * 60_000
const REPAIR_TIMEOUT_MS = 26 * 60_000
const CHECK_TIMEOUT_MS = 4 * 60_000

export interface SetupHooks {
  shell: SetupInput['shell']
  // Why nothing may run on the deploy machine now (a dry run or deploy is running), or null.
  busy: () => string | null
  // Why this folder cannot be used here (the sandbox keeps it inside its own folder), or null.
  wrongPath: (settings: DeploySettings) => string | null
  save: (settings: DeploySettings) => Promise<void>
}

const machineNamed = async (name: unknown): Promise<Machine> => {
  const machines = await allMachines()
  const wanted = typeof name === 'string' ? name.trim().toLowerCase() : ''
  const machine = machines.find((one) => one.name.toLowerCase() === wanted || one.id === wanted)
  if (!machine) throw new HttpError(400, 'Choose one of your machines first')
  const status = await vmStatus(true, machine.host)
  if (status.state !== 'ok') throw new HttpError(503, `${machine.name} does not answer. Turn it on, or choose another machine.`)
  return machine
}

const run = async (machine: Machine, input: SetupInput, timeoutMs: number) => {
  const result = await runRemote<unknown>(SETUP_SCRIPT, input, machine.host, () => undefined, timeoutMs)
  if (result.error || result.answer === null) throw new HttpError(502, result.error ?? `${machine.name} gave no answer`)
  return result.answer
}

const look = async (machine: Machine, hooks: SetupHooks): Promise<SetupLook> => lookFrom(machine.name, await run(machine, { mode: 'look', dir: '', shell: hooks.shell }, LOOK_TIMEOUT_MS))

const folderOf = (machine: Machine, raw: unknown, hooks: SetupHooks): DeploySettings => {
  const settings = settingsFrom({ machine: machine.name, path: raw })
  if ('problem' in settings) throw new HttpError(400, settings.problem)
  const wrong = hooks.wrongPath(settings)
  if (wrong) throw new HttpError(400, wrong)
  return settings
}

const clone = async (machine: Machine, hooks: SetupHooks): Promise<SetupLook> => {
  const found = await look(machine, hooks)
  if (!found.cloneTo) throw new HttpError(409, found.monos.length === 0 ? `mono is not on ${machine.name}. Copy it there first in Settings › Connections: anchor-deployment goes next to it.` : 'anchor-deployment is already next to mono.')
  const settings = folderOf(machine, found.cloneTo, hooks)
  const answer = (await run(machine, { mode: 'clone', dir: settings.path, shell: hooks.shell }, CLONE_TIMEOUT_MS)) as { error?: string }
  if (answer.error) throw new HttpError(502, answer.error)
  return look(machine, hooks)
}

const check = async (machine: Machine, raw: unknown, hooks: SetupHooks): Promise<{ checks: SetupCheck[]; saved: boolean }> => {
  const settings = folderOf(machine, raw, hooks)
  const checks = setupChecks(factsFrom(await run(machine, { mode: 'check', dir: settings.path, shell: hooks.shell }, CHECK_TIMEOUT_MS)), machine.name, settings.path)
  const saved = allPass(checks)
  if (saved) await hooks.save(settings)
  return { checks, saved }
}

const repair = async (machine: Machine, given: Record<string, unknown>, hooks: SetupHooks) => {
  const kind = SETUP_REPAIRS.find((one) => one === given.repair)
  if (!kind) throw new HttpError(400, 'Unknown repair')
  const settings = folderOf(machine, given.path, hooks)
  const answer = (await run(machine, { mode: 'repair', repair: kind, dir: settings.path, shell: hooks.shell }, REPAIR_TIMEOUT_MS)) as { error?: string }
  if (answer.error) throw new HttpError(502, answer.error)
  return check(machine, given.path, hooks)
}

const notBusy = (hooks: SetupHooks) => {
  const busy = hooks.busy()
  if (busy) throw new HttpError(409, busy)
}

export const setupRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>, hooks: SetupHooks): Promise<unknown> => {
  if (url.pathname === '/deploy/setup/look' && method === 'GET') return look(await machineNamed(url.searchParams.get('machine')), hooks)
  if (url.pathname === '/deploy/setup/clone' && method === 'POST') {
    const given = await body()
    return clone(await machineNamed(given.machine), hooks)
  }
  if (url.pathname === '/deploy/setup/check' && method === 'POST') {
    notBusy(hooks)
    const given = await body()
    return check(await machineNamed(given.machine), given.path, hooks)
  }
  if (url.pathname === '/deploy/setup/repair' && method === 'POST') {
    notBusy(hooks)
    const given = await body()
    return repair(await machineNamed(given.machine), given, hooks)
  }
  throw new HttpError(404, 'Unknown deploy setup route')
}
