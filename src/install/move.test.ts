import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeComputers } from './fakeComputers'

type Computers = Awaited<ReturnType<typeof makeComputers>>
let at: Computers

beforeEach(async () => {
  at = await makeComputers()
})
afterEach(() => {
  expect(at.log()).not.toContain('OUTSIDE')
  at.end()
})

const read = (...parts: string[]) => readFileSync(path.join(...parts), 'utf8')
const json = (...parts: string[]) => JSON.parse(read(...parts)) as Record<string, unknown>
const onMac = (words = '') => at.run(`--on mac --yes --port ${at.port} ${words}`)
const onVm = (words = '') => at.run(`--on dev-vm --yes --no-app --port ${at.port} ${words}`)

// Every case runs the real installer with made-up programs, which takes some seconds.
describe.skipIf(process.platform !== 'darwin')('./install move and remove', { timeout: 90_000 }, () => {
  it('moves to the VM and back with the data', async () => {
    await onMac('--no-app')
    const mac = at.folder(at.homes.mac)
    const vm = at.folder(at.homes.vm)
    writeFileSync(path.join(mac, 'data', 'a__b__1.review.json'), '{"mine":true}')
    writeFileSync(path.join(mac, 'data', 'machines.json'), '{"machines":[],"prs":{"a/b#1":"dev-vm"},"builtInRepoFolder":"/Users/dana/mono"}')
    at.runs([{ key: 'a/b#1', kind: 'review', startedAt: 'now', survivesRestart: true }])
    expect((await at.run('move --on dev-vm --yes')).out).toContain('Claude is working')
    at.runs([])

    const there = await at.run('move --on dev-vm --yes')
    expect(there.out).toContain('✓ Copied your data and checked it')
    expect(there.out).toMatch(/Switched off the old copy on this Mac its data stays as a backup in \S+data-before-move-/)
    expect(there.code).toBe(0)
    expect(json(vm, 'data', 'a__b__1.review.json')).toEqual({ mine: true })
    expect(json(vm, 'data', 'machines.json')).toEqual({ machines: [], prs: { 'a/b#1': 'dev-vm' } })
    expect(at.list(mac).filter((name) => name.startsWith('data'))).toEqual([expect.stringContaining('data-before-move-')])
    expect((await at.run('status')).out).toContain('dev-vm')

    writeFileSync(path.join(vm, 'data', 'a__b__2.review.json'), '{"later":true}')
    const back = await at.run('move --yes')
    expect(back.code).toBe(0)
    expect(json(mac, 'data', 'a__b__2.review.json')).toEqual({ later: true })
    expect(at.list(path.join(at.homes.mac, 'Library', 'LaunchAgents'))).toEqual(['local.software-factory.plist'])
    expect(json(mac, 'current', 'environment.json').PR_REVIEW_MACHINE_NAME).toBe('This Mac')
    expect((await at.run('status')).code).toBe(0)

    expect(at.list(vm).some((name) => name.startsWith('data-before-move-'))).toBe(true)
    expect((await at.run('remove --data --yes', { input: 'delete my data\n' })).code).toBe(0)
    expect(existsSync(mac)).toBe(false)
    expect(existsSync(vm)).toBe(false)
  })

  it('says where a backup stays when the machine of before does not answer', async () => {
    await onVm()
    expect((await at.run('move --yes')).code).toBe(0)
    at.flag('down-dev-vm')
    const { code, out } = await at.run('remove --data --yes', { input: 'delete my data\n' })
    expect(code).toBe(0)
    expect(out).toContain('dev-vm did not answer. A backup from your move is still there')
    expect(existsSync(at.folder(at.homes.mac))).toBe(false)
  })

  it('puts everything back when the move does not work', async () => {
    await onMac('--no-app')
    const before = await at.build()
    writeFileSync(path.join(at.folder(at.homes.mac), 'data', 'a__b__1.review.json'), '{"mine":true}')
    at.flag('bad-build')
    const { code, out } = await at.run('move --on dev-vm --yes')
    expect(code).toBe(1)
    expect(out).toContain('Your copy runs on this Mac again, as before')
    expect(await at.build()).toBe(before)
    expect(json(at.folder(at.homes.mac), 'data', 'a__b__1.review.json')).toEqual({ mine: true })
    expect(at.list(at.folder(at.homes.vm)).filter((name) => name.startsWith('data'))).toEqual([])
    expect((await at.run('status')).code).toBe(0)
  })

  it('removes the app and keeps the data, or takes it too after typed words', async () => {
    await onMac('--name test')
    const root = at.folder(at.homes.mac, '.software-factory-test')
    expect(at.list(path.join(at.homes.mac, 'Applications'))).toEqual(['Software Factory test.app'])
    expect((await at.run('remove --name test', { input: 'n\n' })).out).toContain('Nothing was removed')
    const removed = await at.run('remove --yes --name test')
    expect(removed.code).toBe(0)
    expect(removed.out).toContain(`Your data: ${path.join(root, 'data')}`)
    expect(await at.answers()).toBe(false)
    expect(at.list(root)).toEqual(['data'])
    expect(at.list(path.join(at.homes.mac, 'Applications'))).toEqual([])
    expect(at.list(path.join(at.homes.mac, 'Library', 'LaunchAgents'))).toEqual([])

    expect((await onMac('--no-app --name test')).out).toContain('Your data from before is still here')
    expect((await at.run('remove --data --yes --name test', { input: 'yes\n' })).out).toContain('Nothing was removed')
    expect((await at.run('remove --data --yes --name test', { input: 'delete my data\n' })).code).toBe(0)
    expect(existsSync(root)).toBe(false)
  })

  it('removes a copy from the VM, with its tunnel', async () => {
    await onVm()
    const { code, out } = await at.run('remove --yes')
    expect(code).toBe(0)
    expect(out).toContain('on dev-vm')
    expect(at.list(at.folder(at.homes.vm))).toEqual(['data'])
    expect(existsSync(at.folder(at.homes.mac))).toBe(false)
    expect(at.list(path.join(at.homes.vm, '.config', 'systemd', 'user'))).toEqual([])
  })
})
