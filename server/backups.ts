import path from 'node:path'
import { type Backup, BACKUP_EVERY_MS, BACKUP_PREFIX, backupKey, backupOfBranch, backupRef, type BackupStore, type BackupTarget, isBackupRef, isOff, NO_BACKUPS, SECRET_FILES, type SnapshotAnswer, targetOfRun, withFailure, withoutFinished, withSnapshot, writesCode } from '../src/factory/backup.ts'
import { laneOf } from '../src/hub/jobs.ts'
import { DELETE_SCRIPT, SNAPSHOT_SCRIPT } from './backupScripts.ts'
import { activeRuns, currentRun, onRunEnd, type RunView } from './claude.ts'
import { loadHub } from './hub.ts'
import { allJobs } from './jobs.ts'
import { allMachines, type Machine } from './machines.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { runRemoteNode } from './vm.ts'
import { listWork } from './work.ts'

const FILE = path.join(DATA_DIR, 'backups.json')
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const TIMEOUT_MS = 5 * 60_000

export const readBackups = async (): Promise<BackupStore> => ({ ...NO_BACKUPS, ...((await readJson(FILE)) as Partial<BackupStore> | null) })

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (store: BackupStore) => BackupStore): Promise<BackupStore> => {
  const next = writing.then(async () => {
    const before = await readBackups()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

const itemNames = async (): Promise<(key: string) => string | null> => {
  const [jobs, { items }] = await Promise.all([allJobs(), listWork(true)])
  return (key) => {
    const [area, id = ''] = key.split(':')
    const job = area === 'job' ? jobs.find((candidate) => candidate.id === id) : undefined
    const work = area === 'work' ? items.find((item) => item.id === id) : undefined
    return job ? laneOf(job) : work ? (work.ticket ?? work.id) : null
  }
}

// One machine is asked once at a time; two snapshots of the same worktree would only fight over the push.
const busy = new Map<string, Promise<unknown>>()
const oneAtATime = <T>(machine: string, work: () => Promise<T>): Promise<T> => {
  const next = (busy.get(machine) ?? Promise.resolve()).then(work, work)
  busy.set(machine, next.catch(() => undefined))
  return next
}

const save = (machine: Machine, targets: readonly BackupTarget[]): Promise<void> =>
  oneAtATime(machine.id, async () => {
    const store = await readBackups()
    const wanted = targets.filter((target) => !isOff(store, machine.id, target.repo, Date.now()))
    if (wanted.length === 0) return
    const last = Object.fromEntries(Object.values(store.backups).filter((backup) => backup.machine === machine.id).map((backup) => [backup.worktree, backup]))
    const { saved, failed } = await runRemoteNode<SnapshotAnswer>(SNAPSHOT_SCRIPT, { repo: REPO, secret: SECRET_FILES, prefix: BACKUP_PREFIX, last, targets: wanted.map(({ owner, ...target }) => ({ ...target, ref: backupRef(owner, target.session) })) }, machine.host, TIMEOUT_MS)
    const at = new Date().toISOString()
    for (const failure of failed) console.error(`[pr-review] ${failure.path} on ${machine.name} was not backed up: ${failure.why}`)
    await change((before) => {
      const kept = saved.reduce((current, result) => withSnapshot(current, machine.id, result.repo ?? REPO, result, at), before)
      return failed.reduce((current, failure) => withFailure(current, machine.id, failure.repo, failure.why, at), kept)
    })
  })

// A backup that fails is told in the log and never reaches the run.
const quietly = (what: string, work: Promise<unknown>): void => void work.catch((error: unknown) => console.error(`[pr-review] ${what} failed`, error instanceof Error ? error.message : error))

const backUpRun = async (key: string, run: RunView): Promise<void> => {
  const machine = (await allMachines()).find((candidate) => candidate.host === run.host)
  const target = targetOfRun({ ...run, key }, REPO, await itemNames())
  if (machine && target) await save(machine, [target])
}
onRunEnd((key, run) => {
  if (run.host && writesCode(run)) quietly(`the backup after ${key}`, backUpRun(key, run))
})

const targetsNow = async (): Promise<Map<string, BackupTarget[]>> => {
  const [machines, names, { items }, hub] = await Promise.all([allMachines(), itemNames(), listWork(), loadHub(false).catch(() => null)])
  const found = new Map<string, BackupTarget[]>()
  const add = (machine: Machine | undefined, target: BackupTarget | null) => {
    if (machine && target) found.set(machine.id, [...(found.get(machine.id) ?? []), target])
  }
  for (const { key, host } of activeRuns()) {
    const run = currentRun(key)
    if (run && host) add(machines.find((machine) => machine.host === host), targetOfRun({ ...run, key }, REPO, names))
  }
  const prs = (hub?.projects ?? []).flatMap((project) => project.prs)
  for (const item of items)
    for (const session of item.sessions ?? []) {
      const own = prs.filter((pr) => pr.headRef === session.branch)
      if (session.error || (own.length > 0 && own.every((pr) => pr.state !== 'open'))) continue
      add(machines.find((machine) => machine.id === session.machine), { repo: own[0]?.repo ?? REPO, owner: own[0] ? `pr-${own[0].number}` : (item.ticket ?? item.id), session: session.name, branch: session.branch })
    }
  return found
}

const forget = async (): Promise<void> => {
  const hub = await loadHub(false)
  const { old } = await change((store) => withoutFinished(store, hub.projects.flatMap((project) => project.prs), Date.now()))
  const machines = await allMachines()
  for (const repo of new Set(old.map((entry) => entry.repo))) {
    const refs = old.filter((entry) => entry.repo === repo && isBackupRef(entry.ref)).map((entry) => entry.ref)
    const usual = old.find((entry) => entry.repo === repo)?.machine
    // Any machine with a clone can delete the names, so a machine that is down does not keep them alive.
    for (const machine of [...machines].sort((left, right) => Number(right.id === usual) - Number(left.id === usual))) {
      const done = await runRemoteNode<{ deleted?: string[] }>(DELETE_SCRIPT, { repo, refs }, machine.host, TIMEOUT_MS).catch(() => null)
      if (!done?.deleted) continue
      const gone = new Set(done.deleted)
      await change((store) => ({ ...store, old: store.old.filter((entry) => !gone.has(entry.ref)) }))
      break
    }
  }
}

registerTimer({
  name: 'work-backups',
  label: 'Backups of unfinished work',
  everyMs: BACKUP_EVERY_MS,
  safety: 'outward',
  run: async () => {
    const [machines, targets] = await Promise.all([allMachines(), targetsNow()])
    await Promise.all([...targets].map(([id, wanted]) => save(machines.find((machine) => machine.id === id) as Machine, wanted).catch((error: unknown) => console.error(`[pr-review] no backups from ${id}`, error instanceof Error ? error.message : error))))
    await forget()
  },
})

export const backupFor = async (repo: string, branch: string): Promise<Backup | null> => backupOfBranch(await readBackups(), repo, branch)
export const dropBackup = (machine: string, worktree: string): Promise<BackupStore> =>
  change((store) => {
    const { [backupKey(machine, worktree)]: _gone, ...backups } = store.backups
    return { ...store, backups }
  })
