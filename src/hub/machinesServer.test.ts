import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const data = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'machines-'))), 'data')
const file = path.join(data, 'machines.json')
const saved = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>

let machines: typeof import('../../server/machines.ts')

beforeAll(async () => {
  mkdirSync(data, { recursive: true })
  vi.stubEnv('PR_REVIEW_DATA_DIR', data)
  vi.stubEnv('PR_REVIEW_SSH_HOST', 'local')
  vi.stubEnv('PR_REVIEW_MACHINE_NAME', 'This Mac')
  machines = await import('../../server/machines.ts')
})
beforeEach(() => writeFileSync(file, JSON.stringify({ machines: [{ id: 'homebox', name: 'homebox', host: 'me@homebox', cpuLimit: 70 }], projects: { 'ANCR-1': 'dev-vm' }, prs: {}, builtInVpn: '10.0.0.1:5432' })))

describe('the machines of a copy that works on its own machine', () => {
  it('names the default machine as the installer said, and keeps the id old data points to', async () => {
    const view = await machines.listMachines(null)
    expect(view.defaultMachine).toBe('dev-vm')
    expect(view.machines[0]).toEqual({ id: 'dev-vm', name: 'This Mac', host: 'local', vpnCheck: '10.0.0.1:5432', builtIn: true })
    expect((await machines.machineOfProject('ANCR-1')).name).toBe('This Mac')
  })

  it('lets you add a machine called dev-vm beside it, but no second one of a name, and no other "local"', async () => {
    const view = await machines.addMachine({ name: 'dev-vm', host: 'dev-vm' })
    expect(view.machines.at(-1)).toMatchObject({ id: 'dev-vm-2', name: 'dev-vm', host: 'dev-vm' })
    await expect(machines.addMachine({ name: 'this mac', host: 'elsewhere' })).rejects.toThrow('already exists')
    await expect(machines.addMachine({ name: 'here', host: 'local' })).rejects.toThrow('the machine the app runs on')
  })

  it('says the name of the machine a project is on', async () => {
    await expect(machines.setProjectMachine({ ticket: 'ANCR-1', machine: 'homebox' })).rejects.toThrow('ANCR-1 already works on This Mac')
  })
})

describe('the folder with the code, per machine', () => {
  it('is kept for the default machine and for any other, and can be cleared', async () => {
    const first = await machines.setRepoFolder({ name: 'This Mac', folder: '~/Projects/mono/' })
    expect(first.machines[0]).toMatchObject({ repoFolder: '~/Projects/mono', vpnCheck: '10.0.0.1:5432' })
    const second = await machines.setRepoFolder({ name: 'homebox', folder: '/srv/mono' })
    expect(second.machines.map((machine) => machine.repoFolder)).toEqual(['~/Projects/mono', '/srv/mono'])
    expect(saved()).toMatchObject({ builtInRepoFolder: '~/Projects/mono', builtInVpn: '10.0.0.1:5432', projects: { 'ANCR-1': 'dev-vm' } })
    const cleared = await machines.setRepoFolder({ name: 'This Mac', folder: null })
    expect(cleared.machines.map((machine) => machine.repoFolder)).toEqual([undefined, '/srv/mono'])
    expect(saved()).not.toHaveProperty('builtInRepoFolder')
  })

  it('stays when other settings of the machine change', async () => {
    await machines.setRepoFolder({ name: 'homebox', folder: '/srv/mono' })
    await machines.setRepoFolder({ name: 'This Mac', folder: '~/mono' })
    await machines.setMachineSettings({ id: 'homebox', cpuLimit: 50 })
    const view = await machines.setMachineSettings({ id: 'dev-vm', vpnCheck: null })
    expect(view.machines).toEqual([expect.objectContaining({ repoFolder: '~/mono' }), expect.objectContaining({ repoFolder: '/srv/mono', cpuLimit: 50 })])
  })

  it('refuses what is not a whole path, and an unknown machine', async () => {
    for (const folder of ['mono', '~', '~/a/../b', '/a b', '$(rm)', '/a;b', 5]) await expect(machines.setRepoFolder({ name: 'homebox', folder })).rejects.toThrow('Type the whole path')
    await expect(machines.setRepoFolder({ name: 'nobody', folder: '/a' })).rejects.toThrow('Unknown machine')
  })
})
