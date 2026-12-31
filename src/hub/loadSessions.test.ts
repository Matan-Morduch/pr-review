import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sandboxEnv } from '../../server/sandbox/prepare.ts'
import { LOAD_SCRIPT, noAnswerText, type RemoteLoad } from '../../server/vm.ts'

const ID = '9a26c320-337f-404b-a097-0a2d80325f9b'
const RESUMED = '11111111-2222-4333-8444-555555555555'
const FORKED = '22222222-3333-4444-8555-666666666666'

// The load script as a machine runs it, through the sandbox ssh: its ps lists the Claude sessions of the made-up home.
const loadOf = (prepare: (home: string) => void, { runsHere = false } = {}): RemoteLoad => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'load-')))
  const home = path.join(root, 'home', 'dev-vm')
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  prepare(home)
  const bin = path.resolve('sandbox/bin')
  const env = { ...sandboxEnv({ LANG: 'C' }, root, bin, path.dirname(process.execPath)), PR_REVIEW_SANDBOX: root }
  const ran = spawnSync(path.join(bin, 'ssh'), ['-o', 'BatchMode=yes', 'dev-vm', 'node -'], { encoding: 'utf8', env, input: `const INPUT = ${JSON.stringify({ repo: 'acme/app' })};\nconst RUNS_HERE = ${runsHere};\n${LOAD_SCRIPT}` })
  const marker = ran.stdout.lastIndexOf('\n@@RESULT@@')
  if (marker === -1) throw new Error(ran.stderr || ran.stdout)
  return JSON.parse(ran.stdout.slice(marker + '\n@@RESULT@@'.length)) as RemoteLoad
}

const session = (home: string, pid: number, file: Record<string, unknown>) => writeFileSync(path.join(home, '.claude', 'sessions', `${pid}.json`), JSON.stringify({ pid, ...file }))
const processes = (home: string, list: Record<string, unknown>[]) => writeFileSync(path.join(home, '.claude', 'fake-ps.json'), JSON.stringify(list))

describe('the load script lists the Claude sessions of a machine', () => {
  it('reads each session file: id, folder, branch, state and times, and keeps the count as before', () => {
    const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000
    const load = loadOf((home) => {
      const tree = path.join(home, 'pr-review-work', 'w-abc123')
      mkdirSync(path.join(tree, 'go'), { recursive: true })
      mkdirSync(path.join(home, 'mono', '.git', 'worktrees', 'w'), { recursive: true })
      writeFileSync(path.join(home, 'mono', '.git', 'worktrees', 'w', 'HEAD'), 'ref: refs/heads/matan/ancr-1-work\n')
      writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(home, 'mono', '.git', 'worktrees', 'w')}\n`)
      session(home, 900001, { sessionId: ID, cwd: path.join(tree, 'go'), startedAt: minutesAgo(90), status: 'busy', updatedAt: minutesAgo(1), statusUpdatedAt: minutesAgo(2), name: 'secret words' })
      session(home, 900002, { sessionId: RESUMED, cwd: path.join(home, 'notes'), startedAt: minutesAgo(30), status: 'idle', updatedAt: minutesAgo(10) })
      processes(home, [{ pid: 900003, args: `claude -p --model x --resume ${FORKED} --fork-session --session-id ${RESUMED} Tell me the secret`, minutes: 5, cpu: 12.5 }, { pid: 900004, args: 'node vite.js', minutes: 5 }])
    })
    expect(load.sessions).toBe(3)
    const byPid = Object.fromEntries((load.claude ?? []).map((found) => [found.pid, found]))
    expect(byPid[900001]).toMatchObject({ sessionId: ID, cwd: expect.stringMatching(/w-abc123\/go$/), branch: 'matan/ancr-1-work', state: 'running', upSeconds: expect.any(Number) })
    expect(byPid[900001].upSeconds).toBeGreaterThanOrEqual(89 * 60)
    expect(Date.parse(byPid[900001].lastAt ?? '')).toBeLessThan(Date.now() - 60_000)
    expect(byPid[900002]).toMatchObject({ sessionId: RESUMED, state: 'idle', branch: null })
    expect(byPid[900003]).toMatchObject({ sessionId: RESUMED, state: 'running', cpu: 12.5 })
    expect(JSON.stringify(load)).not.toMatch(/secret/i)
  })

  it('measures what each session and all it started use of the CPU right now', () => {
    const load = loadOf((home) => {
      session(home, 900031, { sessionId: ID, cwd: path.join(home, 'notes') })
      processes(home, [{ pid: 900032, ppid: 900031, args: 'node jest', cpu: 200 }, { pid: 900033, ppid: 900032, args: 'node worker', cpu: 200 }, { pid: 900034, args: 'node vite.js', cpu: 100 }])
    })
    const [used] = load.cpuUse?.claude ?? []
    expect(used.pid).toBe(900031)
    // Four of the eight processors of a made-up machine.
    expect(used.use).toBeGreaterThan(0.3)
    expect(used.use).toBeLessThan(0.7)
    expect(load.cpuUse).toMatchObject({ others: [], groups: [], mac: false })
  })

  it('leaves a session in Desktop or Documents alone on this Mac, where macOS would ask the person first', () => {
    const inDesktop = (home: string) => {
      const folder = path.join(home, 'Desktop', 'other')
      mkdirSync(path.join(folder, '.git'), { recursive: true })
      writeFileSync(path.join(folder, '.git', 'HEAD'), 'ref: refs/heads/side\n')
      session(home, 900021, { sessionId: ID, cwd: folder, status: 'idle' })
    }
    expect(loadOf(inDesktop, { runsHere: true }).claude).toEqual([expect.objectContaining({ pid: 900021, branch: null, cwd: expect.stringMatching(/Desktop\/other$/) })])
    expect(loadOf(inDesktop).claude).toEqual([expect.objectContaining({ pid: 900021, branch: 'side' })])
  })

  it('still reads the branch there when the code of the app is in the same place', () => {
    const load = loadOf((home) => {
      const code = path.join(home, 'Desktop', 'Projects', 'app')
      mkdirSync(code, { recursive: true })
      spawnSync('git', ['init', '-q', '-b', 'work', code])
      spawnSync('git', ['-C', code, 'remote', 'add', 'origin', 'https://github.com/acme/app.git'])
      session(home, 900022, { sessionId: ID, cwd: code, status: 'idle' })
    }, { runsHere: true })
    expect(load.repoRoot).toMatch(/Desktop\/Projects\/app$/)
    expect(load.claude).toEqual([expect.objectContaining({ pid: 900022, branch: 'work' })])
  })

  it('says what to do when macOS may be asking', () => {
    expect(noAnswerText('local', 45_000, 'darwin')).toMatch(/choose Allow, then check again$/)
    expect(noAnswerText('homebox', 45_000, 'darwin')).toBe('homebox did not answer within 45s')
  })

  it('reads a session id from --resume when no file and no --session-id names it', () => {
    const load = loadOf((home) => processes(home, [{ pid: 900005, args: `/home/m/.local/bin/claude --resume ${ID}`, minutes: 2 }]))
    expect(load.claude).toEqual([expect.objectContaining({ pid: 900005, sessionId: ID, state: 'unknown' })])
  })

  it('sends the last name given with /rename, and nothing else of the transcript', () => {
    const transcript = (home: string, cwd: string, id: string, lines: Record<string, unknown>[]) => {
      const folder = path.join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
      mkdirSync(folder, { recursive: true })
      writeFileSync(path.join(folder, `${id}.jsonl`), lines.map((line) => JSON.stringify({ sessionId: id, ...line })).join('\n') + '\n')
    }
    const load = loadOf((home) => {
      const cwd = path.join(home, 'vault')
      session(home, 900011, { sessionId: ID, cwd, status: 'idle' })
      transcript(home, cwd, ID, [{ type: 'user', message: { content: 'secret prompt' } }, { type: 'custom-title', customTitle: 'First name' }, { type: 'ai-title', aiTitle: 'secret guess' }, { type: 'custom-title', customTitle: 'Vault cleanup' }])
      session(home, 900012, { sessionId: RESUMED, cwd, status: 'idle', name: 'Named here', nameSource: 'user' })
      session(home, 900013, { sessionId: FORKED, cwd, status: 'idle', name: 'secret auto name', nameSource: 'auto' })
      transcript(home, cwd, FORKED, [{ type: 'ai-title', aiTitle: 'secret guess' }])
    })
    const nameOf = Object.fromEntries((load.claude ?? []).map((found) => [found.pid, found.name]))
    expect(nameOf).toEqual({ 900011: 'Vault cleanup', 900012: 'Named here', 900013: null })
    expect(JSON.stringify(load)).not.toMatch(/secret/i)
  })

  it('has an empty list on a machine without Claude', () => {
    expect(loadOf(() => undefined)).toMatchObject({ sessions: 0, claude: [] })
  })
})
