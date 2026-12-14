import { tierOf } from '../lib/runPolicy'

// Work in progress is kept on GitHub under names that are no branch, so nobody sees them and nothing runs for them.
export const BACKUP_PREFIX = 'refs/pr-review-wip'
export const BACKUP_KEEP_MS = 14 * 24 * 60 * 60_000
export const BACKUP_EVERY_MS = 10 * 60_000
const FAILS_BEFORE_OFF = 3
const OFF_FOR_MS = 24 * 60 * 60_000

const SAFE_REF = /^refs\/pr-review-wip\/[a-z0-9][a-z0-9._-]*\/[a-z0-9-]+$/

export const refPart = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'work'

export const backupRef = (owner: string, session: string): string => `${BACKUP_PREFIX}/${refPart(owner)}/${refPart(session)}`
export const isBackupRef = (ref: string): boolean => SAFE_REF.test(ref)

// Tried on the whole path, in lower case. The script on the machine gets these as text, so they stay plain patterns.
export const SECRET_FILES: readonly string[] = [
  '(^|/)\\.env(rc)?($|[._-](?!(example|sample|template)$))',
  '(^|/)[^/]*\\.env$',
  '(^|/)\\.(npmrc|netrc|pypirc|pgpass|dockercfg|git-credentials|htpasswd)$',
  '(^|/)\\.(aws|ssh|gnupg|kube|docker)/',
  '(^|/)id_(rsa|dsa|ecdsa|ed25519)[^/]*$',
  '\\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc|gpg|tfstate|tfvars)(\\.backup)?$',
  '(^|/)kubeconfig(\\.ya?ml)?$',
  '(^|/)[^/]*(credential|secret|passwd|password|service[-_]?account|api[-_]?key|private[-_]?key|access[-_]?token|auth[-_]?token)[^/]*\\.(json|ya?ml|txt|toml|ini|cfg|conf|properties|env|csv|xml)$',
  '(^|/)(credentials|secrets?|tokens?)$',
]
const SECRET = SECRET_FILES.map((pattern) => new RegExp(pattern))
export const looksSecret = (path: string): boolean => SECRET.some((pattern) => pattern.test(path.toLowerCase()))

export interface Backup {
  ref: string
  repo: string
  machine: string
  worktree: string
  branch: string | null
  // The commit the worktree was on.
  base: string
  // Null: everything was pushed to the branch already, so the branch itself is the backup.
  sha: string | null
  tree: string
  files: number
  skipped: string[]
  session: string
  // When the worktree was last known to be safe on GitHub.
  at: string
  // When something was last really pushed; what makes it old.
  changedAt: string
}

export interface BackupStore {
  backups: Record<string, Backup>
  off: Record<string, { why: string; at: string; fails: number }>
  // Names that nobody needs any more, deleted on the next round.
  old: { ref: string; repo: string; machine: string }[]
}
export const NO_BACKUPS: BackupStore = { backups: {}, off: {}, old: [] }

export const backupKey = (machine: string, worktree: string): string => `${machine}:${worktree}`
const placeOf = (machine: string, repo: string) => `${machine} ${repo.toLowerCase()}`

export const isOff = (store: BackupStore, machine: string, repo: string, now: number): boolean => {
  const off = store.off[placeOf(machine, repo)]
  return off !== undefined && off.fails >= FAILS_BEFORE_OFF && now - Date.parse(off.at) < OFF_FOR_MS
}

export interface BackupTarget {
  repo: string
  owner: string
  session: string
  path?: string
  branch?: string
  // For a run that works in the shared clone: back up the worktrees it made since then, never the clone itself.
  since?: string
}

export interface SnapshotResult {
  path: string
  repo?: string
  branch: string | null
  ref: string
  session: string
  base: string
  sha: string | null
  tree: string
  files: number
  skipped: string[]
  changed: boolean
}

export interface SnapshotAnswer {
  saved: SnapshotResult[]
  failed: { repo: string; path: string; why: string }[]
}

export const withSnapshot = (store: BackupStore, machine: string, repo: string, result: SnapshotResult, at: string): BackupStore => {
  const key = backupKey(machine, result.path)
  const before = store.backups[key]
  const { changed, path, repo: _repo, ...kept } = result
  const left = before && (before.ref !== result.ref || (before.sha !== null && result.sha === null)) && before.sha !== null ? [{ ref: before.ref, repo: before.repo, machine }] : []
  const { [placeOf(machine, repo)]: _works, ...off } = store.off
  return {
    backups: { ...store.backups, [key]: { ...kept, repo, machine, worktree: path, at, changedAt: changed || !before ? at : before.changedAt } },
    off,
    old: [...store.old.filter((entry) => entry.ref !== result.ref), ...left],
  }
}

export const withFailure = (store: BackupStore, machine: string, repo: string, why: string, at: string): BackupStore => {
  const key = placeOf(machine, repo)
  return { ...store, off: { ...store.off, [key]: { why: why.slice(0, 300), at, fails: (store.off[key]?.fails ?? 0) + 1 } } }
}

export interface BackedPr {
  repo: string
  headRef: string
  state: 'open' | 'merged' | 'closed'
}

export const withoutFinished = (store: BackupStore, prs: readonly BackedPr[], now: number): BackupStore => {
  const finished = (backup: Backup) => {
    const own = prs.filter((pr) => pr.repo.toLowerCase() === backup.repo.toLowerCase() && pr.headRef === backup.branch)
    return own.length > 0 && own.every((pr) => pr.state !== 'open')
  }
  const gone = Object.entries(store.backups).filter(([, backup]) => finished(backup) || now - Date.parse(backup.changedAt) > BACKUP_KEEP_MS)
  if (gone.length === 0) return store
  const names = new Set(gone.map(([key]) => key))
  return {
    ...store,
    backups: Object.fromEntries(Object.entries(store.backups).filter(([key]) => !names.has(key))),
    old: [...store.old, ...gone.flatMap(([, { ref, repo, machine, sha }]) => (sha === null ? [] : [{ ref, repo, machine }]))],
  }
}

export interface RunToBack {
  key: string
  kind: string
  policy?: string
  cwd?: string
  sessionId: string
  startedAt: string
}

const PR_RUN = /^([^:\s]+\/[^#\s]+)#(\d+)$/

export const writesCode = (run: Pick<RunToBack, 'kind' | 'policy'>): boolean => tierOf(run.policy ?? run.kind) === 'code'

// `itemOf` names the ticket or the item behind a run that belongs to no pull request.
export const targetOfRun = (run: RunToBack, repo: string, itemOf: (key: string) => string | null): BackupTarget | null => {
  if (!run.cwd || !writesCode(run)) return null
  const pr = PR_RUN.exec(run.key)
  return { repo: pr?.[1] ?? repo, owner: pr ? `pr-${pr[2]}` : (itemOf(run.key) ?? run.key), session: run.sessionId, path: run.cwd, since: run.startedAt }
}

// A branch can be checked out on two machines. Only the one that had the work says what was in it.
export const backupOfBranch = (store: BackupStore, machine: string, repo: string, branch: string): Backup | null =>
  Object.values(store.backups)
    .filter((backup) => backup.machine === machine && backup.repo.toLowerCase() === repo.toLowerCase() && backup.branch === branch)
    .sort((left, right) => right.at.localeCompare(left.at))[0] ?? null
