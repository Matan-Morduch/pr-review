import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEPLOY_SCRIPT, type DeployInput, type RemoteAnswer } from '../../server/deployRemote'

let root = ''
const env = () => ({ PATH: `${path.join(root, 'bin')}:${process.env.PATH}`, HOME: path.join(root, 'home'), GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: env() as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const checkout = () => path.join(root, 'anchor-deployment')
const origin = () => path.join(root, 'origin.git')
const mono = () => path.join(root, 'mono')
const monoCommits: string[] = []

const values = (sha: string) => `images:\n  anchor-scout: ${sha}\n  anchor-cato: ${sha}\n`
const prodCommit = (cwd: string, sha: string, date: string, freeze = false) => {
  writeFileSync(path.join(cwd, 'values.yaml'), values(sha))
  writeFileSync(path.join(cwd, 'deploy-settings.json'), `${JSON.stringify({ deployFreeze: freeze }, null, 4)}\n`)
  git(cwd, 'add', '-A')
  execFileSync('git', ['-C', cwd, 'commit', '-qm', 'deploy anchor to production'], { env: { ...env(), GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } as NodeJS.ProcessEnv })
}

// A stand-in for yarn: prints what lifecycle would, with the arguments it got and whether a Slack token was set.
// A real deploy (no --dryRun) commits values.yaml and pushes, as lifecycle does.
const FAKE_YARN = `#!/bin/bash
echo "ARGS $(printf '%s|' "$@")"
echo "TOKEN \${SLACK_REPORTER_TOKEN}"
echo "Starting deploy!"
if [[ " $* " == *" --dryRun "* ]]; then
  echo "Changelog:"
  echo "abcdef123456 a@b.c feat: one (#1)"
  echo "***************"
  echo "Dry run, stopping here..."
else
  printf 'images:\\n  anchor-scout: %s\\n  anchor-cato: %s\\n' "$NEXT_IMAGE" "$NEXT_IMAGE" > values.yaml
  git commit -qm "$4" values.yaml && git push -q origin production
  echo "See the #production-status Slack channel for deployment updates"
fi
echo "Deploy Complete!"
`

const run = (input: Partial<DeployInput> = {}, extra: Record<string, string> = {}) => {
  const full: DeployInput = { dir: checkout(), mode: 'dry', message: 'deploy anchor to production', force: false, check: [], shell: 'none', ...input }
  const out = execFileSync(process.execPath, ['-'], { encoding: 'utf8', input: `const INPUT = ${JSON.stringify(full)};\n${DEPLOY_SCRIPT}`, env: { ...env(), ...extra } as NodeJS.ProcessEnv })
  const at = out.lastIndexOf('\n@@RESULT@@')
  return { output: out.slice(0, at), answer: JSON.parse(out.slice(at + '\n@@RESULT@@'.length)) as RemoteAnswer }
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'deploy-remote-')))
  mkdirSync(path.join(root, 'bin'))
  mkdirSync(path.join(root, 'home'))
  writeFileSync(path.join(root, 'bin', 'yarn'), FAKE_YARN)
  chmodSync(path.join(root, 'bin', 'yarn'), 0o755)
  monoCommits.length = 0
  execFileSync('git', ['init', '-q', '-b', 'master', mono()])
  for (const name of ['one', 'two', 'three']) {
    writeFileSync(path.join(mono(), 'file.txt'), `${name}\n`)
    git(mono(), 'add', '-A')
    git(mono(), 'commit', '-qm', name)
    monoCommits.push(git(mono(), 'rev-parse', 'HEAD'))
  }
  execFileSync('git', ['init', '-q', '--bare', '-b', 'production', origin()])
  execFileSync('git', ['clone', '-q', origin(), checkout()], { stdio: 'ignore', env: env() as NodeJS.ProcessEnv })
  git(checkout(), 'checkout', '-q', '-b', 'production')
  prodCommit(checkout(), monoCommits[0], '2026-12-18T09:00:00+02:00')
  prodCommit(checkout(), monoCommits[1], '2026-12-19T11:40:00+02:00')
  git(checkout(), 'push', '-q', '-u', 'origin', 'production')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the script that runs lifecycle on the deploy machine', { timeout: 30_000 }, () => {
  it('runs the dry run with a placeholder Slack token and streams its output', () => {
    const { output, answer } = run()
    expect(output).toContain('ARGS lifecycle|deploy|--dryRun|')
    expect(output).toContain('TOKEN unused-in-a-dry-run')
    expect(output).toContain('Dry run, stopping here...')
    expect(answer.refused).toBeUndefined()
    expect(answer.exitCode).toBe(0)
    expect(answer.freeze).toBe(false)
    expect(answer.after).toMatchObject({ branch: 'production', changed: [] })
    expect(answer.after?.head).toBe(answer.after?.upstream)
  })

  it('passes the message as one word and --force only when asked', () => {
    const { output } = run({ mode: 'deploy', message: 'ship it; rm -rf /', force: true }, { NEXT_IMAGE: monoCommits[2] })
    expect(output).toContain('ARGS lifecycle|deploy|-m|ship it; rm -rf /|--force|')
    expect(output).toContain('TOKEN made-up-token')
  })

  it('refuses a checkout that is not on production', () => {
    git(checkout(), 'checkout', '-q', '-b', 'other')
    const { output, answer } = run()
    expect(answer.refused).toBe('anchor-deployment is on other, not on production.')
    expect(output).not.toContain('ARGS')
  })

  it('refuses uncommitted changes, but not an untracked file', () => {
    writeFileSync(path.join(checkout(), '.DS_Store'), 'x')
    expect(run().answer.refused).toBeUndefined()
    writeFileSync(path.join(checkout(), 'values.yaml'), 'changed\n')
    expect(run().answer.refused).toBe('anchor-deployment has uncommitted changes: values.yaml.')
  })

  it('refuses local commits a deploy would push', () => {
    writeFileSync(path.join(checkout(), 'note.txt'), 'x\n')
    git(checkout(), 'add', '-A')
    git(checkout(), 'commit', '-qm', 'local')
    expect(run().answer.refused).toBe('anchor-deployment has 1 local commit(s) that are not on origin/production, and a deploy would push them.')
  })

  it('a deploy refuses during a freeze; a dry run still runs and says the freeze is on', () => {
    const other = path.join(root, 'other')
    execFileSync('git', ['clone', '-q', '-b', 'production', origin(), other], { stdio: 'ignore', env: env() as NodeJS.ProcessEnv })
    prodCommit(other, monoCommits[1], '2026-12-19T12:00:00+02:00', true)
    git(other, 'push', '-q', 'origin', 'production')
    const deploy = run({ mode: 'deploy' })
    expect(deploy.answer).toEqual({ refused: 'The deploy freeze is on.', freeze: true })
    expect(deploy.output).not.toContain('ARGS')
    expect(run().answer.freeze).toBe(true)
  })

  it('never runs twice at once on the machine, and takes over a lock left for more than 45 minutes', () => {
    const lock = path.join(root, 'home', '.pr-review', 'deploy.lock')
    mkdirSync(lock, { recursive: true })
    expect(run().answer.refused).toBe('Another dry run or deploy is running on this machine.')
    const old = new Date(Date.now() - 50 * 60_000)
    utimesSync(lock, old, old)
    expect(run().answer.refused).toBeUndefined()
    expect(existsSync(lock)).toBe(false)
  })

  it('proves which commits production runs, and since which production commit', () => {
    const { answer } = run({ check: [monoCommits[0].slice(0, 12), monoCommits[1].slice(0, 12), monoCommits[2].slice(0, 12), 'deadbeefdead', 'not a sha'] })
    expect(answer.checks).toEqual({
      [monoCommits[0].slice(0, 12)]: { inProd: true, since: null },
      [monoCommits[1].slice(0, 12)]: { inProd: true, since: '2026-12-19T11:40:00+02:00' },
      [monoCommits[2].slice(0, 12)]: { inProd: false, since: null },
      deadbeefdead: { inProd: null, since: null },
    })
  })

  it('after a deploy the new commit is in production and the checkout matches origin', () => {
    const { output, answer } = run({ mode: 'deploy', check: [monoCommits[2]] }, { NEXT_IMAGE: monoCommits[2] })
    expect(output).toContain('See the #production-status Slack channel')
    expect(answer.checks?.[monoCommits[2]]?.inProd).toBe(true)
    expect(answer.checks?.[monoCommits[2]]?.since).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(answer.after?.head).toBe(answer.after?.upstream)
    expect(readFileSync(path.join(checkout(), 'values.yaml'), 'utf8')).toContain(monoCommits[2])
  })

  it('refuses while a lifecycle command started by hand runs on the machine, not for a prompt that names one', () => {
    mkdirSync(path.join(root, 'by-hand', 'scripts'), { recursive: true })
    writeFileSync(path.join(root, 'by-hand', 'scripts', 'lifecycle.js'), 'setTimeout(() => {}, 20000)\n')
    const prompt = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)', 'run yarn lifecycle deploy with scripts/lifecycle.js'], { stdio: 'ignore' })
    expect(run().answer.refused).toBeUndefined()
    prompt.kill()
    const other = spawn(process.execPath, [path.join(root, 'by-hand', 'scripts', 'lifecycle.js'), 'deploy'], { stdio: 'ignore' })
    try {
      const { output, answer } = run()
      expect(answer.refused).toBe('A lifecycle command is already running on this machine (pid ' + other.pid + ').')
      expect(output).not.toContain('ARGS')
    } finally {
      other.kill()
    }
  })

  it('says so when there is no checkout', () => {
    expect(run({ dir: path.join(root, 'missing') }).answer.refused).toBe(`There is no git checkout at ${path.join(root, 'missing')}.`)
  })
})
