import { describe, expect, it } from 'vitest'
import { BACKUP_KEEP_MS, backupOfBranch, backupRef, isBackupRef, isOff, looksSecret, NO_BACKUPS, type SnapshotResult, targetOfRun, withFailure, withoutFinished, withSnapshot } from './backup'

const at = (hour: number) => new Date(Date.UTC(2026, 11, 10, hour)).toISOString()
const result = (over: Partial<SnapshotResult> = {}): SnapshotResult => ({ path: '/home/a/wt/7', branch: 'feat', ref: backupRef('pr-7', 's1'), session: 's1', base: 'b', sha: 'c', tree: 't', files: 2, skipped: [], changed: true, ...over })
const REPO = 'acme/app'

describe('names', () => {
  it('are never a branch and never hold anything odd', () => {
    expect(backupRef('ANCR-9112', 'A1b2')).toBe('refs/pr-review-wip/ancr-9112/a1b2')
    expect(isBackupRef(backupRef('../../heads/master', 's'))).toBe(true)
    expect(backupRef('../../heads/master', 's')).toBe('refs/pr-review-wip/heads-master/s')
    expect(isBackupRef('refs/heads/master')).toBe(false)
  })
  it.each(['.env', 'a/.env.local', 'prod.env', 'x/credentials.json', 'id_ed25519', 'a/server.pem', 'k8s/secrets.yaml', '.aws/credentials', '.npmrc', 'my_api-key.txt', 'infra/prod.tfvars', '.envrc', 'prod.tfstate.backup', 'ops/kubeconfig'])('%s looks like a secret', (file) => expect(looksSecret(file)).toBe(true))
  it.each(['environment.ts', 'services/secrets/handler.go', 'keyboard.ts', 'a/token.go', 'src/credentials.ts', 'monkey.go', 'web/.env.example', 'kubeconfig.go'])('%s does not', (file) => expect(looksSecret(file)).toBe(false))
})

describe('what is backed up', () => {
  const run = { key: 'acme/app#7', kind: 'review', cwd: '/w', sessionId: 's1', startedAt: at(1) }
  it('only runs that write code', () => {
    expect(targetOfRun(run, REPO, () => null)).toMatchObject({ repo: REPO, owner: 'pr-7', path: '/w', session: 's1' })
    expect(targetOfRun({ ...run, kind: 'order' }, REPO, () => null)).toBeNull()
    expect(targetOfRun({ ...run, policy: 'merge-judge' }, REPO, () => null)).toBeNull()
    expect(targetOfRun({ ...run, key: 'job:1', kind: 'job:fix' }, REPO, () => 'ANCR-1')).toMatchObject({ owner: 'ANCR-1' })
  })
})

describe('the store', () => {
  it('keeps the newest backup per worktree and forgets a name that is no longer used', () => {
    const one = withSnapshot(NO_BACKUPS, 'dev-vm', REPO, result(), at(1))
    const same = withSnapshot(one, 'dev-vm', REPO, result({ changed: false }), at(2))
    expect(backupOfBranch(same, 'dev-vm', REPO, 'feat')).toMatchObject({ at: at(2), changedAt: at(1) })
    const other = withSnapshot(same, 'dev-vm', REPO, result({ ref: backupRef('pr-7', 's2'), session: 's2' }), at(3))
    expect(other.old).toEqual([{ ref: backupRef('pr-7', 's1'), repo: REPO, machine: 'dev-vm' }])
    const pushed = withSnapshot(other, 'dev-vm', REPO, result({ ref: backupRef('pr-7', 's2'), sha: null, changed: false }), at(4))
    expect(pushed.old).toHaveLength(2)
    expect(backupOfBranch(pushed, 'dev-vm', REPO, 'feat')?.sha).toBeNull()
  })
  it('a newer, clean checkout of the branch on another machine does not hide the work', () => {
    const work = withSnapshot(NO_BACKUPS, 'homebox', REPO, result(), at(1))
    const both = withSnapshot(work, 'dev-vm', REPO, result({ sha: null, files: 0 }), at(5))
    expect(backupOfBranch(both, 'homebox', REPO, 'feat')).toMatchObject({ sha: 'c', files: 2 })
    expect(backupOfBranch(both, 'anchor-mac', REPO, 'feat')).toBeNull()
  })
  it('goes off for a repository after three failures in a row, for a day', () => {
    const failed = (count: number) => Array.from({ length: count }).reduce<typeof NO_BACKUPS>((store) => withFailure(store, 'dev-vm', REPO, 'refused', at(1)), NO_BACKUPS)
    expect(isOff(failed(2), 'dev-vm', REPO, Date.parse(at(2)))).toBe(false)
    expect(isOff(failed(3), 'dev-vm', REPO, Date.parse(at(2)))).toBe(true)
    expect(isOff(failed(3), 'homebox', REPO, Date.parse(at(2)))).toBe(false)
    expect(isOff(failed(3), 'dev-vm', REPO, Date.parse(at(2)) + 25 * 60 * 60_000)).toBe(false)
    expect(withSnapshot(failed(3), 'dev-vm', REPO, result(), at(3)).off).toEqual({})
  })
  it('lets go of a backup when its PR is merged or closed, or after 14 days', () => {
    const store = withSnapshot(NO_BACKUPS, 'dev-vm', REPO, result(), at(1))
    const pr = (state: 'open' | 'merged' | 'closed') => [{ repo: REPO, headRef: 'feat', state }]
    expect(withoutFinished(store, pr('open'), Date.parse(at(2)))).toBe(store)
    expect(withoutFinished(store, pr('merged'), Date.parse(at(2)))).toMatchObject({ backups: {}, old: [{ ref: backupRef('pr-7', 's1') }] })
    expect(withoutFinished(store, [], Date.parse(at(1)) + BACKUP_KEEP_MS + 1).old).toHaveLength(1)
  })
})
