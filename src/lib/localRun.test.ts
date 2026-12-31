import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const SESSION = '3f6a2f0e-58a1-4c36-9a55-0a1b2c3d4e5f'
const kept = { HOME: process.env.HOME, PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV }
let home = ''
let folder = ''

// A Claude that starts a child of its own and then works for a long time.
const CLAUDE = `#!/bin/bash
cat > "$HOME/asked"
sleep 300 &
echo $! > "$HOME/child"
echo $$ > "$HOME/claude"
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"At work"}]}}'
wait
`

beforeAll(() => {
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'local-run-')))
  home = path.join(folder, 'home')
  mkdirSync(path.join(folder, 'bin'), { recursive: true })
  mkdirSync(home)
  writeFileSync(path.join(folder, 'bin', 'claude'), CLAUDE)
  // An ssh that is called fails the test: this machine is reached without it.
  writeFileSync(path.join(folder, 'bin', 'ssh'), '#!/bin/bash\ntouch "$HOME/ssh-was-called"\nexit 255\n')
  chmodSync(path.join(folder, 'bin', 'claude'), 0o755)
  chmodSync(path.join(folder, 'bin', 'ssh'), 0o755)
  process.env.HOME = home
  process.env.PATH = `${path.join(folder, 'bin')}:${path.dirname(process.execPath)}:${kept.PATH}`
  vi.stubEnv('PR_REVIEW_SSH_HOST', 'local')
  vi.stubEnv('PR_REVIEW_MACHINE_NAME', 'This Mac')
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(folder, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', '')
})
afterAll(() => {
  vi.unstubAllEnvs()
  Object.assign(process.env, kept)
  rmSync(folder, { recursive: true, force: true })
})

const until = async (is: () => boolean) => {
  await vi.waitFor(() => expect(is()).toBe(true), { timeout: 10_000, interval: 50 })
}
const pidIn = (name: string) => Number(readFileSync(path.join(home, name), 'utf8'))
const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const forget = () => ['asked', 'child', 'claude'].forEach((name) => rmSync(path.join(home, name), { force: true }))

describe('a command on this machine, without ssh', { timeout: 30_000 }, () => {
  it('runs a remote script in the home folder and returns its answer', async () => {
    const { runRemoteNode } = await import('../../server/vm.ts')
    const script = `process.stdout.write('\\n@@RESULT@@' + JSON.stringify({ given: INPUT.word, cwd: process.cwd(), home: require('os').homedir(), env: process.env.NODE_ENV ?? null, app: process.env.PR_REVIEW_DATA_DIR ?? null }))`
    expect(await runRemoteNode(script, { word: "it's 1" }, 'local')).toEqual({ given: "it's 1", cwd: home, home, env: null, app: null })
    expect(existsSync(path.join(home, 'ssh-was-called'))).toBe(false)
  })

  it('names the machine in an error, and says what the command said', async () => {
    const { runRemoteNode } = await import('../../server/vm.ts')
    await expect(runRemoteNode(`console.error('no such thing'); process.exit(3)`, {}, 'local')).rejects.toThrow(/^This Mac: no such thing$/)
  })

  it('is always reachable, and runs more commands at once than a login limit allows', async () => {
    const { runAsUser, vmStatus } = await import('../../server/vm.ts')
    expect((await vmStatus(true, 'local')).state).toBe('ok')
    const started = Date.now()
    const answers = await Promise.all(Array.from({ length: 8 }, () => runAsUser('local', home, 'sleep 1; pwd', 20_000)))
    expect(answers.map((answer) => answer.output.trim())).toEqual(Array.from({ length: 8 }, () => home))
    expect(Date.now() - started).toBeLessThan(6000)
  })

  it('ends what a script started when the script takes too long', async () => {
    const { runRemoteNode } = await import('../../server/vm.ts')
    const script = `const child = require('child_process').spawn('sleep', ['300']); require('fs').writeFileSync(require('os').homedir() + '/slow', String(child.pid)); setInterval(() => {}, 1000)`
    await expect(runRemoteNode(script, {}, 'local', 2500)).rejects.toThrow('This Mac did not answer within 2.5s')
    await until(() => !isAlive(pidIn('slow')))
  })
})

describe('a Claude run on this machine', { timeout: 30_000 }, () => {
  it('stops Claude and what Claude started', async () => {
    forget()
    const { currentRun, startRun, stopRun } = await import('../../server/claude.ts')
    startRun('test:local', { kind: 'chat', prompt: 'Do it', path: home, sessionId: SESSION, resume: false, host: 'local' })
    await until(() => currentRun('test:local')?.events.some((event) => event.text === 'At work') === true)
    expect(readFileSync(path.join(home, 'asked'), 'utf8')).toBe('Do it')
    const [claude, child] = [pidIn('claude'), pidIn('child')]
    expect([isAlive(claude), isAlive(child)]).toEqual([true, true])
    stopRun('test:local')
    await until(() => !isAlive(claude) && !isAlive(child))
    await until(() => currentRun('test:local')?.status === 'error')
  })

  it('goes on when the app goes away, and can still be stopped with what it started', async () => {
    forget()
    const { spawnSsh } = await import('../../server/sshGate.ts')
    const { runAsUser, sshArgs } = await import('../../server/vm.ts')
    const { detachedStartCommand, stopHereCommand } = await import('../../server/remoteRun.ts')
    const runId = '7c0c8d4e-7a53-4d6c-8f0b-1a2b3c4d5e6f'
    // Its own session: the stop of the test before ends whatever carries that session's id, and may come only now.
    const session = '5f3d2c1b-9a87-4e65-b432-10fedcba9876'
    const app = spawnSsh(sshArgs(detachedStartCommand(runId, home, `claude --session-id ${session}`), 'local'), 'local')
    app.stdin.end('Go')
    await until(() => existsSync(path.join(home, 'claude')))
    const [claude, child] = [pidIn('claude'), pidIn('child')]
    const group = Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(claude)], { encoding: 'utf8' }))
    expect(group).not.toBe(Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)], { encoding: 'utf8' })))
    // A later app knows only the id of the run and of the session.
    await runAsUser('local', home, stopHereCommand('00000000-0000-4000-8000-000000000000', 'another-session-id'), 10_000)
    expect(isAlive(child)).toBe(true)
    await runAsUser('local', home, stopHereCommand(runId, session), 10_000)
    await until(() => !isAlive(claude) && !isAlive(child))
  })
})

describe('what a command on this machine gets from the app', () => {
  it('leaves out what npm and vite set for the app', async () => {
    const { localEnv } = await import('../../server/localRun.ts')
    expect(localEnv({ HOME: '/h', NODE_ENV: 'production', npm_config_prefix: '/x', INIT_CWD: '/app', PR_REVIEW_PORT: '5199', GH_TOKEN: 'kept', PATH: '/app/node_modules/.bin:/app/node_modules/npm/node_modules/@npmcli/run-script/lib/node-gyp-bin:/opt/node/bin:/usr/bin' })).toEqual({ HOME: '/h', GH_TOKEN: 'kept', PATH: '/opt/node/bin:/usr/bin' })
  })
})
