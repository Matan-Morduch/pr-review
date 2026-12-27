import { writeFileSync } from 'node:fs'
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

const onMac = (words = '') => at.run(`--on mac --yes --port ${at.port} ${words}`)

// Every case runs the real installer with made-up programs, which takes some seconds.
describe.skipIf(process.platform !== 'darwin')('./install update', { timeout: 90_000 }, () => {
  it('updates, keeps three versions and a backup of the data, and says how far behind it is', async () => {
    await onMac('--no-app')
    const root = at.folder(at.homes.mac)
    expect((await at.run('update')).out).toContain('You already have the newest version')
    for (let turn = 0; turn < 3; turn += 1) {
      at.newerVersion()
      const before = await at.build()
      const status = await at.run('status')
      expect(status.out).toContain('1 behind GitHub')
      const { code, out } = await at.run('update')
      expect(out).toContain('Ready.')
      expect(code).toBe(0)
      expect(await at.build()).not.toBe(before)
    }
    expect(at.list(path.join(root, 'versions'))).toHaveLength(3)
    expect(at.list(path.join(root, 'backups'))).toHaveLength(3)
  })

  it('goes back to the version before when the new one does not answer', async () => {
    await onMac('--no-app')
    const before = await at.build()
    at.newerVersion()
    at.flag('bad-build')
    const { code, out } = await at.run('update')
    expect(code).toBe(1)
    expect(out).toContain('did not answer within 10 seconds')
    expect(out).toContain('The version from before runs again')
    await expect.poll(at.answers, { timeout: 20_000 }).toBe(true)
    expect(await at.build()).toBe(before)
    expect(at.list(path.join(at.folder(at.homes.mac), 'versions'))).toHaveLength(1)
  })

  it('does not restart while Claude does work that a restart loses', async () => {
    await onMac('--no-app')
    at.newerVersion()
    at.runs([{ key: 'improve', kind: 'improve', startedAt: 'now', survivesRestart: false }])
    const before = await at.build()
    const { code, out } = await at.run('update')
    expect(code).toBe(1)
    expect(out).toContain('improve (improve), since now')
    expect(await at.build()).toBe(before)
    at.runs([{ key: 'a/b#1', kind: 'review', startedAt: 'now', survivesRestart: true }])
    expect((await at.run('update')).code).toBe(0)
  })

  it('does not pull over changes of your own', async () => {
    await onMac('--no-app')
    writeFileSync(path.join(at.clone, 'package.json'), '{"type":"module","mine":1}')
    const { code, out } = await at.run('update')
    expect(code).toBe(1)
    expect(out).toContain('changes of its own')
    expect(out).toContain('git stash')
    expect((await at.run('--yes --no-app')).code).toBe(0)
    expect((await at.run('status')).out).toContain('with changes of your own')
  })
})
