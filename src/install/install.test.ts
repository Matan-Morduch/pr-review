import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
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
describe.skipIf(process.platform !== 'darwin')('./install', { timeout: 90_000 }, () => {
  it('installs on the Mac, starts the app, adds it to Applications and opens the setup page', async () => {
    const { code, out } = await onMac()
    expect(out).toContain('✓ Git, Node')
    expect(out).toMatch(/✓ Installed the app \d+ s\n✓ Built the app \d+ s\n✓ It starts by itself when you log in\n✓ Added Software Factory to Applications/)
    expect(out).toContain(`http://localhost:${at.port}`)
    expect(code).toBe(0)
    await expect.poll(at.log, { timeout: 20_000 }).toContain(`open http://localhost:${at.port}/?at=setup`)

    const root = at.folder(at.homes.mac)
    expect(statSync(root).mode & 0o777).toBe(0o700)
    expect(json(root, 'current', 'environment.json')).toMatchObject({ PR_REVIEW_HOST: '127.0.0.1', PR_REVIEW_PORT: String(at.port), PR_REVIEW_SSH_HOST: 'local', PR_REVIEW_MACHINE_NAME: 'This Mac', PR_REVIEW_INSTALLED: '1' })
    expect(json(root, 'current', 'environment.json')).not.toHaveProperty('PR_REVIEW_DATA_DIR')
    expect(json(root, 'data', 'started.json')).toEqual({ build: await at.build() })
    const plist = read(at.homes.mac, 'Applications', 'Software Factory.app', 'Contents', 'Info.plist')
    expect(plist).toContain(`<key>PRServerURL</key><string>http://localhost:${at.port}</string>`)
    expect(plist).toContain('<key>PRServerIsService</key><true/>')

    const status = await at.run('status')
    expect(status.code).toBe(0)
    expect(status.out).toMatch(/Version .*the newest/)
    expect(status.out).toContain('✓ Page     answers')
  })

  it('leaves an app in Applications that opens something else', async () => {
    const app = path.join(at.homes.mac, 'Applications', 'Software Factory.app', 'Contents')
    mkdirSync(app, { recursive: true })
    writeFileSync(path.join(app, 'Info.plist'), '<plist version="1.0"><dict><key>PRServerURL</key><string>http://homebox:5199</string></dict></plist>')
    expect((await onMac()).out).toContain('opens http://homebox:5199. It stays as it is')
    expect((await at.run('remove --yes')).code).toBe(0)
    expect(read(app, 'Info.plist')).toContain('homebox')
  })

  it('says so when the Mac app cannot be built, and goes on', async () => {
    at.flag('no-swift')
    const { code, out } = await onMac()
    expect(code).toBe(0)
    expect(out).toContain('Not added to Applications: swiftc is missing')
  })

  it('takes the next port when the first is in use', async () => {
    const other = createServer().listen(at.port, '127.0.0.1')
    const { code, out } = await onMac('--no-app')
    other.close()
    expect(code).toBe(0)
    expect(out).toContain(`Port ${at.port} is in use, so it takes ${at.port + 1}`)
  })

  it('leaves nothing when a step does not work, or after Ctrl+C', async () => {
    const root = at.folder(at.homes.mac)
    at.flag('no-npm')
    const failed = await onMac('--no-app')
    expect(failed.code).toBe(1)
    expect(failed.out).toContain('npm error network')
    expect(at.list(path.join(root, 'versions'))).toEqual([])
    at.flag('no-npm', false)
    at.clearLog()
    at.flag('slow-npm')
    const stopped = await at.run(`--on mac --yes --no-app --port ${at.port}`, { stopAt: 'npm ci' })
    expect(stopped.code).toBe(130)
    expect(stopped.out).toContain('Stopped. Nothing was changed.')
    expect(at.list(path.join(root, 'versions'))).toEqual([])
    expect(existsSync(path.join(root, 'install.json'))).toBe(false)
    expect(at.log()).not.toContain('bootstrap')
    at.flag('slow-npm', false)
    expect((await onMac('--no-app')).code).toBe(0)
  })

  it('takes a first copy that does not answer away again', async () => {
    at.flag('bad-build')
    const { code, out } = await onMac('--no-app')
    expect(code).toBe(1)
    expect(out).toContain('The app was not installed')
    expect(at.list(path.join(at.homes.mac, 'Library', 'LaunchAgents'))).toEqual([])
    expect((await at.run('status')).out).toContain('There is no copy installed')
  })

  it('installs on a VM and keeps a tunnel to it', async () => {
    const { code, out } = await onVm()
    expect(out).toMatch(/✓ Connected to dev-vm Linux, \d+ GB free\n✓ Copied the app there and built it \d+ s\n✓ It runs there day and night restarts with the VM\n✓ This Mac keeps a private ssh tunnel to it/)
    expect(out).toContain(`http://localhost:${at.port} (from dev-vm)`)
    expect(code).toBe(0)
    expect(json(at.folder(at.homes.vm), 'current', 'environment.json')).toMatchObject({ PR_REVIEW_MACHINE_NAME: 'dev-vm', PR_REVIEW_SSH_HOST: 'local' })
    expect(at.log()).toContain(`tunnel 127.0.0.1:${at.port}:127.0.0.1:${at.port} dev-vm`)
    expect(at.list(path.join(at.folder(at.homes.mac), 'versions'))).toEqual([])
    const status = await at.run('status')
    expect(status.out).toContain('✓ Tunnel   open')
    expect(status.code).toBe(0)
  })

  it('prints the command when only an administrator can keep it running', async () => {
    at.flag('no-linger')
    expect((await onVm()).out).toMatch(/ssh -t dev-vm sudo loginctl enable-linger \S+/)
  })

  it('says what to check when the VM does not answer', async () => {
    at.flag('down-dev-vm')
    const { code, out } = await onVm()
    expect(code).toBe(1)
    expect(out).toContain('dev-vm does not answer')
    expect(out).toContain('ssh dev-vm')
  })
})
