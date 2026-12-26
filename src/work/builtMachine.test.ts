import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'built-machine-')), 'data')
const write = (name: string, value: unknown) => writeFileSync(path.join(dataDir, name), JSON.stringify(value))
const slicePr = { owner: 'anchor-g', repo: 'mono', number: 15405 }
const otherPr = { owner: 'anchor-g', repo: 'mono', number: 15000 }

let machines: typeof import('../../server/machines.ts')

// The live #15405: its project and its saved machine say homebox, its slice was built in a herdr session on dev-vm.
beforeAll(async () => {
  mkdirSync(path.join(dataDir, 'work'), { recursive: true })
  write('machines.json', { machines: [{ id: 'homebox', name: 'homebox', host: 'matan@homebox' }], projects: { 'ANCR-2713': 'homebox' }, prs: { 'anchor-g/mono#15405': 'homebox', 'anchor-g/mono#15000': 'homebox' } })
  write('work/w-83c570a39862.json', {
    id: 'w-83c570a39862',
    ticket: 'ANCR-2713',
    machine: 'homebox',
    sessions: [{ name: 'ancr-2713-s6', machine: 'dev-vm', branch: 'ancr-2713-s6-protect-pending', at: '2026-12-17T11:57:10.890Z' }],
    buildMarks: { S6: { state: 'done', pr: 15405, note: '' } },
  })
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SSH_HOST', 'dev-vm')
  machines = await import('../../server/machines.ts')
})

describe('the machine of a PR a work built', () => {
  it('is the machine of its build session, over the machine saved for it', async () => {
    expect(machines.hostOfPr(slicePr)).toBe('dev-vm')
    const view = await machines.listMachines(slicePr)
    expect(view.prMachine).toBe('dev-vm')
    expect(view.prBuiltOn).toEqual({ machine: 'dev-vm', session: 'ancr-2713-s6', slice: 'S6' })
  })

  it('is not moved to the project machine by itself', async () => {
    await expect(machines.setPrMachine(slicePr, { machine: 'homebox' })).rejects.toThrow('Claude built this PR on dev-vm (ancr-2713-s6), so it works there')
    expect((await machines.setPrMachine(slicePr, { machine: 'dev-vm' })).prMachine).toBe('dev-vm')
  })

  it('leaves other PRs where they were saved', async () => {
    expect(machines.hostOfPr(otherPr)).toBe('matan@homebox')
  })

  it('stays with the session the PR page already attached', () => {
    write('machines.json', { machines: [{ id: 'homebox', name: 'homebox', host: 'matan@homebox' }], projects: {}, prs: { 'anchor-g/mono#15405': 'homebox' } })
    write('anchor-g__mono__15405.review.json', { target: { cwd: '/home/matan/x', worktree: '/home/matan/x', sessionId: 's', started: true } })
    try {
      expect(machines.hostOfPr(slicePr)).toBe('matan@homebox')
    } finally {
      rmSync(path.join(dataDir, 'anchor-g__mono__15405.review.json'))
    }
  })

  it('follows the build session checkout the PR page attached, over a stale saved machine (live #15405)', async () => {
    write('machines.json', { machines: [{ id: 'homebox', name: 'homebox', host: 'matan@homebox' }], projects: { 'ANCR-2713': 'homebox' }, prs: { 'anchor-g/mono#15405': 'homebox' } })
    const tree = '/home/matanmorduch/pr-review-work/sessions/ancr-2713-s6'
    write('anchor-g__mono__15405.review.json', { target: { cwd: tree, worktree: tree, sessionId: '8c369128-b969-448a-bc95-c20d67d27a63', started: false } })
    try {
      expect(machines.hostOfPr(slicePr)).toBe('dev-vm')
      expect((await machines.listMachines(slicePr)).prMachine).toBe('dev-vm')
    } finally {
      rmSync(path.join(dataDir, 'anchor-g__mono__15405.review.json'))
    }
  })

  it('keeps the machine its checkout was found on once a session is attached', async () => {
    write('machines.json', { machines: [{ id: 'homebox', name: 'homebox', host: 'matan@homebox' }], projects: { 'ANCR-2713': 'homebox' }, prs: { 'anchor-g/mono#15405': 'homebox' } })
    expect(machines.hostOfPr(slicePr)).toBe('dev-vm')
    await machines.pinPrMachine(slicePr)
    const tree = '/home/matanmorduch/pr-review-worktrees/mono-15405'
    write('anchor-g__mono__15405.review.json', { target: { cwd: tree, worktree: tree, sessionId: 's', started: false } })
    try {
      expect(machines.hostOfPr(slicePr)).toBe('dev-vm')
      expect((await machines.listMachines(slicePr)).prMachine).toBe('dev-vm')
    } finally {
      rmSync(path.join(dataDir, 'anchor-g__mono__15405.review.json'))
    }
  })

  it('pins a PR nothing built where it was saved, and an unsaved one on the default machine', async () => {
    write('machines.json', { machines: [{ id: 'homebox', name: 'homebox', host: 'matan@homebox' }], projects: {}, prs: { 'anchor-g/mono#15000': 'homebox' } })
    await machines.pinPrMachine(otherPr)
    await machines.pinPrMachine({ owner: 'anchor-g', repo: 'mono', number: 14999 })
    expect((await machines.placements()).prs).toMatchObject({ 'anchor-g/mono#15000': 'homebox', 'anchor-g/mono#14999': 'dev-vm' })
  })
})
