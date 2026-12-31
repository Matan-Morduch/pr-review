import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { again, hostFor, readOptions } from '../../installer/options.mjs'
import { sshCommand, unreachable } from '../../installer/place.mjs'
import { pressed, took } from '../../installer/screen.mjs'
import { appPlist, appUnit, lostByRestart, placesOf, searchPathOf, tunnelArguments, tunnelPlist, versionsToDrop } from '../../installer/worker.mjs'

const settings = { node: '/opt/homebrew/bin/node', port: 5199, machineName: 'This Mac', searchPath: '/opt/homebrew/bin:/usr/bin:/a & b' }

describe('the words after ./install', () => {
  it('installs when nothing is said, and asks', () => {
    expect(readOptions([])).toMatchObject({ command: 'install', on: null, port: null, name: null, yes: false })
  })

  it('reads every flag, also written with =', () => {
    expect(readOptions(['--on', 'me@dev-vm', '--port=5312', '--yes', '--no-app', '--no-open', '--name', 'test'])).toMatchObject({ on: 'me@dev-vm', port: 5312, yes: true, noApp: true, noOpen: true, name: 'test' })
    expect(readOptions(['remove', '--data'])).toMatchObject({ command: 'remove', data: true })
  })

  it.each([
    [['--on', '-oProxyCommand=x'], 'ssh name'],
    [['--on'], 'needs a value'],
    [['--port', '80'], '1024'],
    [['--name', '../x'], 'small letters'],
    [['--data'], 'only goes with'],
    [['upgrade'], 'I do not know "upgrade"'],
  ])('refuses %j in plain words', (words, text) => {
    expect(() => readOptions(words)).toThrow(text)
  })

  it('knows this computer from an ssh name', () => {
    expect(hostFor('mac', 'darwin')).toBeNull()
    expect(hostFor('here', 'linux')).toBeNull()
    expect(hostFor('dev-vm', 'darwin')).toBe('dev-vm')
    expect(() => hostFor('mac', 'linux')).toThrow('--on here')
  })

  it('repeats the name of a second copy in every command it shows', () => {
    expect(again(null, 'update')).toBe('./install update')
    expect(again('test')).toBe('./install --name test')
  })
})

describe('the keys of a question', () => {
  it('goes around with the arrows and chooses with return or a number', () => {
    expect(pressed(0, { name: 'down', sequence: '\x1b[B' }, 2)).toEqual({ at: 1, chosen: false })
    expect(pressed(0, { name: 'up', sequence: '\x1b[A' }, 2)).toEqual({ at: 1, chosen: false })
    expect(pressed(1, { name: 'return', sequence: '\r' }, 2)).toEqual({ at: 1, chosen: true })
    expect(pressed(0, { name: '2', sequence: '2' }, 2)).toEqual({ at: 1, chosen: true })
    expect(pressed(0, { name: '3', sequence: '3' }, 2)).toEqual({ at: 0, chosen: false })
  })

  it('writes times as people do', () => {
    expect([took(200), took(14_200), took(65_000)]).toEqual(['1 s', '14 s', '1 min 5 s'])
  })
})

describe('the services', () => {
  it('gives a second copy names of its own', () => {
    expect(placesOf(null, '/Users/dana')).toMatchObject({ root: '/Users/dana/.software-factory', label: 'local.software-factory', unit: 'software-factory.service' })
    expect(placesOf('test', '/Users/dana')).toMatchObject({ root: '/Users/dana/.software-factory-test', label: 'local.software-factory-test', tunnelLabel: 'local.software-factory-test.tunnel' })
  })

  it('writes the environment both the plist and the unit need, and only for this machine', () => {
    const places = placesOf(null, '/Users/dana')
    const plist = appPlist({ places, ...settings })
    expect(plist).toContain('<key>PR_REVIEW_HOST</key><string>127.0.0.1</string>')
    expect(plist).toContain('<key>PR_REVIEW_SSH_HOST</key><string>local</string>')
    expect(plist).toContain('<key>PR_REVIEW_MACHINE_NAME</key><string>This Mac</string>')
    expect(plist).toContain('<string>/opt/homebrew/bin:/usr/bin:/a &amp; b</string>')
    expect(plist).toContain('<key>AbandonProcessGroup</key><true/>')
    expect(plist).not.toContain('PR_REVIEW_DATA_DIR')
    const unit = appUnit({ places, ...settings, machineName: 'dev-vm' })
    expect(unit).toContain('Environment="PR_REVIEW_INSTALLED=1"')
    expect(unit).toContain('Environment="PR_REVIEW_MACHINE_NAME=dev-vm"')
    expect(unit).toContain('ExecStart="/opt/homebrew/bin/node" "/Users/dana/.software-factory/current/node_modules/vite/bin/vite.js" "preview"')
    expect(unit).toContain('KillMode=process')
    expect(unit).toContain('CPUWeight=10000')
  })

  it('writes signs that systemd reads in its own way twice', () => {
    expect(appUnit({ places: placesOf(null, '/home/a%b'), ...settings, searchPath: '/x"y' })).toContain('Environment="PATH=/x\\"y"')
    expect(appUnit({ places: placesOf(null, '/home/a%b'), ...settings })).toContain('WorkingDirectory=/home/a%%b/')
  })

  it.skipIf(process.platform !== 'darwin')('writes a plist macOS can read', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'plist-'))
    const places = placesOf('test', '/Users/dana')
    for (const text of [appPlist({ places, ...settings }), tunnelPlist({ places, ssh: '/usr/bin/ssh', host: 'dev-vm', port: 5199, searchPath: '/usr/bin' })]) {
      writeFileSync(path.join(folder, 'a.plist'), text)
      expect(JSON.parse(String(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(folder, 'a.plist')])))).toMatchObject({ RunAtLoad: true, KeepAlive: true })
    }
    rmSync(folder, { recursive: true })
  })

  it('opens the tunnel for this Mac only, and never asks', () => {
    const words = tunnelArguments('dev-vm', 5199).join(' ')
    expect(words).toContain('-L 127.0.0.1:5199:127.0.0.1:5199 dev-vm')
    expect(words).toContain('BatchMode=yes')
    expect(words).toContain('ExitOnForwardFailure=yes')
  })

  it('keeps lasting folders of the login shell, with the folder of Node first', () => {
    expect(searchPathOf('/node/bin', '/usr/bin:/Users/dana/.local/state/fnm_multishells/12_3/bin:/x/node_modules/.bin/:relative', '/usr/bin:/bin')).toBe('/node/bin:/usr/bin:/bin')
  })
})

describe('what an update may do', () => {
  it('keeps the running version, the one before and one more', () => {
    expect(versionsToDrop(['1', '2', '3', '4', '5'], ['5', '4'])).toEqual(['2', '1'])
    expect(versionsToDrop(['1', '2', '3', '4', '5'], ['5', '1'])).toEqual(['3', '2'])
    expect(versionsToDrop(['1'], ['1'])).toEqual([])
  })

  it('stops only for a run that a restart loses', () => {
    const runs = [{ key: 'a', survivesRestart: true }, { key: 'b', survivesRestart: false }]
    expect(lostByRestart(runs)).toEqual([runs[1]])
  })
})

describe('ssh', () => {
  it('never asks, and quotes the command', () => {
    expect(sshCommand('dev-vm', "echo 'a b'")).toEqual(['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15', 'dev-vm', `bash -lc 'echo '\\''a b'\\'''`]])
  })

  it.each([
    ['Host key verification failed.', 'is new to this Mac'],
    ['dana@dev-vm: Permission denied (publickey).', 'needs an ssh key'],
    ['ssh: Could not resolve hostname dev-vm: nodename nor servname provided', 'does not know dev-vm'],
    ['ssh: connect to host dev-vm port 22: Operation timed out', 'Operation timed out'],
  ])('says in plain words what "%s" means', (said, text) => {
    expect(unreachable('dev-vm', said)).toContain(text)
  })
})
