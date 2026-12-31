import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SETUP_SCRIPT, type SetupInput } from '../../server/deploySetupRemote'
import { factsFrom, lookFrom } from './setupChecks'

let root = ''
const home = () => path.join(root, 'home')
const origin = () => path.join(root, 'origin.git')
const env = () => ({
  PATH: `${path.join(root, 'bin')}:${process.env.PATH}`,
  HOME: home(),
  TMPDIR: path.join(root, 'tmp'),
  FAKE_ORIGIN: origin(),
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.com',
})
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: env() as NodeJS.ProcessEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

// gh: clones the made-up origin, and is logged in. yarn: only says its version.
const FAKE_GH = `#!/bin/bash
if [ "$1 $2" = "repo clone" ]; then
  [ "$3" = "anchor-g/anchor-deployment" ] || exit 1
  git clone -q "$FAKE_ORIGIN" "$4" -b production
  exit $?
fi
exit 0
`
const FAKE_YARN = `#!/bin/bash
if [ "$1" = "install" ]; then mkdir node_modules; exit $?; fi
[ "$1" = "--version" ] && echo 1.22.22
`

const run = (input: Partial<SetupInput>) => {
  const full: SetupInput = { mode: 'check', dir: '', shell: 'none', ...input }
  const out = execFileSync(process.execPath, ['-'], {
    encoding: 'utf8',
    input: `const INPUT = ${JSON.stringify(full)};\n${SETUP_SCRIPT}`,
    env: env() as NodeJS.ProcessEnv,
  })
  return JSON.parse(out.slice(out.lastIndexOf('\n@@RESULT@@') + '\n@@RESULT@@'.length)) as unknown
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'deploy-setup-')))
  for (const folder of ['bin', 'home', 'tmp', 'seed']) mkdirSync(path.join(root, folder))
  for (const [name, script] of [
    ['gh', FAKE_GH],
    ['yarn', FAKE_YARN],
  ]) {
    writeFileSync(path.join(root, 'bin', name), script)
    chmodSync(path.join(root, 'bin', name), 0o755)
  }
  execFileSync('git', ['init', '-q', '--bare', '-b', 'production', origin()])
  const seed = path.join(root, 'seed')
  execFileSync('git', ['init', '-q', '-b', 'production', seed])
  writeFileSync(path.join(seed, 'package.json'), JSON.stringify({ scripts: { lifecycle: 'node scripts/lifecycle.js' } }))
  git(seed, 'add', '-A')
  git(seed, 'commit', '-qm', 'one')
  git(seed, 'push', '-q', origin(), 'production')
  const mono = path.join(home(), 'Projects', 'mono')
  mkdirSync(mono, { recursive: true })
  execFileSync('git', ['init', '-q', mono])
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the setup script on the deploy machine', { timeout: 30_000 }, () => {
  it('finds mono and offers to clone next to it', () => {
    mkdirSync(path.join(home(), 'node_modules', 'mono', '.git'), {
      recursive: true,
    })
    expect(lookFrom('dev-vm', run({ mode: 'look' }))).toEqual({
      machine: 'dev-vm',
      folders: [],
      monos: [path.join(home(), 'Projects', 'mono')],
      cloneTo: path.join(home(), 'Projects', 'anchor-deployment'),
    })
  })

  it('clones anchor-deployment on production, finds it then, and never clones over a folder', () => {
    const dir = path.join(home(), 'Projects', 'anchor-deployment')
    expect(run({ mode: 'clone', dir })).toEqual({ cloned: true })
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('production')
    expect(lookFrom('dev-vm', run({ mode: 'look' })).folders).toEqual([dir])
    expect(run({ mode: 'clone', dir })).toEqual({
      error: `${dir} is already there.`,
    })
  })

  it('checks a fresh clone: only the packages are missing', () => {
    const dir = path.join(home(), 'Projects', 'anchor-deployment')
    run({ mode: 'clone', dir })
    const facts = factsFrom(run({ mode: 'check', dir }))
    expect(facts).toEqual({
      checkout: true,
      branch: 'production',
      changed: [],
      fetched: true,
      ahead: 0,
      mono: true,
      lifecycle: true,
      installed: false,
      yarn: true,
      login: true,
      slack: true,
      gh: { ok: true, reason: null },
    })
    mkdirSync(path.join(dir, 'node_modules'))
    expect(factsFrom(run({ mode: 'check', dir })).installed).toBe(true)
  })

  it('finds a wrong branch, a change and a commit that is only there, and changes nothing', () => {
    const dir = path.join(home(), 'Projects', 'anchor-deployment')
    run({ mode: 'clone', dir })
    git(dir, 'checkout', '-q', '-b', 'other')
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'local')
    writeFileSync(path.join(dir, 'package.json'), '{}')
    const facts = factsFrom(run({ mode: 'check', dir }))
    expect(facts).toMatchObject({
      branch: 'other',
      changed: ['package.json'],
      ahead: 1,
      lifecycle: false,
    })
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('other')
    expect(git(dir, 'status', '--porcelain')).toBe('M package.json')
  })

  it('repairs with fixed commands only, and never leaves a branch with changes', () => {
    const dir = path.join(home(), 'Projects', 'anchor-deployment')
    run({ mode: 'clone', dir })
    git(dir, 'checkout', '-q', '-b', 'other')
    expect(run({ mode: 'repair', dir, repair: 'branch' })).toEqual({ repaired: true })
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('production')
    expect(run({ mode: 'repair', dir, repair: 'install' })).toEqual({ repaired: true })
    expect(factsFrom(run({ mode: 'check', dir })).installed).toBe(true)
    git(dir, 'checkout', '-q', 'other')
    writeFileSync(path.join(dir, 'package.json'), '{}')
    expect(run({ mode: 'repair', dir, repair: 'branch' })).toHaveProperty('error')
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('other')
    expect(run({ mode: 'repair', dir, repair: 'mono' })).toHaveProperty('error')
    expect(run({ mode: 'repair', dir, repair: 'rm -rf x' as never })).toEqual({ error: 'The app does not know this repair.' })
  })

  it('says when there is no checkout', () => {
    const facts = factsFrom(run({ mode: 'check', dir: path.join(home(), 'nowhere') }))
    expect(facts.checkout).toBe(false)
    expect(facts.mono).toBe(false)
    expect(existsSync(path.join(home(), 'nowhere'))).toBe(false)
  })
})
