// What the made-up data sets share: where a sandbox keeps its files, how a diff is made, and the checkouts on the made-up machines.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const REPO = 'anchor-g/mono'
export const MIN = 60_000
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR
export const sha = (text) => createHash('sha1').update(text).digest('hex')

export const newSandbox = (folder) => {
  if (!folder) throw new Error('Give the sandbox folder')
  const root = path.resolve(folder)
  if (existsSync(root) && !existsSync(path.join(root, '.sandbox'))) throw new Error(`${root} exists and is not a sandbox folder`)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(path.join(root, 'data', 'work'), { recursive: true })
  writeFileSync(path.join(root, '.sandbox'), 'made-up data, safe to delete\n')
  const now = Date.now()
  return {
    root,
    now,
    ago: (ms) => new Date(now - ms).toISOString(),
    // Two sandboxes side by side must not share session ids: Stop finds a run by its id.
    uuid: (text) => {
      const hex = sha(`${root} ${text}`)
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
    },
    data: (name, value) => writeFileSync(path.join(root, 'data', name), JSON.stringify(value)),
    save: (name, value) => writeFileSync(path.join(root, name), JSON.stringify(value, null, 1)),
  }
}

export const addedFile = (file, lines) => ({ path: file, status: 'added', patch: `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}`, content: `${lines.join('\n')}\n` })

// One hunk with the whole file around it: what both texts share at the start and the end is context.
export const edited = (file, before, after) => {
  let start = 0
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start += 1
  let end = 0
  while (end < Math.min(before.length, after.length) - start && before.at(-1 - end) === after.at(-1 - end)) end += 1
  const lines = [...before.slice(0, start).map((line) => ` ${line}`), ...before.slice(start, before.length - end).map((line) => `-${line}`), ...after.slice(start, after.length - end).map((line) => `+${line}`), ...after.slice(after.length - end).map((line) => ` ${line}`)]
  return { path: file, status: 'modified', patch: `@@ -1,${before.length} +1,${after.length} @@\n${lines.join('\n')}`, content: `${after.join('\n')}\n` }
}

const gitEnv = (root) => ({ PATH: '/usr/bin:/bin', HOME: root, GIT_AUTHOR_NAME: 'Sandbox', GIT_AUTHOR_EMAIL: 'sandbox@example.com', GIT_COMMITTER_NAME: 'Sandbox', GIT_COMMITTER_EMAIL: 'sandbox@example.com' })
export const gitIn = (root) => (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore', env: gitEnv(root) })
// One git process for many refs: a process each made seeding slow on a busy machine.
const refsIn = (root) => (cwd, lines) => execFileSync('git', ['-C', cwd, 'update-ref', '--stdin'], { input: lines.map((line) => `${line}\n`).join(''), stdio: ['pipe', 'ignore', 'ignore'], env: gitEnv(root) })

// A repository with these branches, and a clone of it on every machine.
export const machineClones = (root, branches, hosts = ['dev-vm', 'anchor-mac', 'homebox']) => {
  const git = gitIn(root)
  const origin = path.join(root, 'origin', REPO)
  mkdirSync(origin, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'master', origin])
  writeFileSync(path.join(origin, 'README.md'), 'A made-up repository.\n')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-qm', 'First commit')
  const refs = refsIn(root)
  refs(origin, branches.map((branch) => `create refs/heads/${branch} master`))
  for (const host of hosts) {
    const home = path.join(root, 'home', host)
    mkdirSync(path.join(home, 'wt'), { recursive: true })
    execFileSync('git', ['clone', '-q', origin, path.join(home, 'mono')], { stdio: 'ignore' })
  }
  return { git, pointAtMaster: (names) => refs(origin, names.map((name) => `update ${name} master`)), worktree: (host, branch, folder) => git(path.join(root, 'home', host, 'mono'), 'worktree', 'add', '-q', '-B', branch, path.join(root, 'home', host, 'wt', folder), `origin/${branch}`) }
}

// Machines that were set up before: Spec Kit's bug skills are there.
export const bugSkillsOn = (root, hosts = ['dev-vm', 'anchor-mac', 'homebox']) => {
  for (const host of hosts) for (const step of ['assess', 'fix', 'test']) {
    const folder = path.join(root, 'home', host, '.claude', 'skills', `speckit-bug-${step}`)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'SKILL.md'), 'A made-up skill.\n')
  }
}

// A made-up demo Backoffice token, so the preview dev test's token check passes on this machine.
export const demoTokenOn = (root, host) => {
  mkdirSync(path.join(root, 'home', host, '.pr-review'), { recursive: true })
  writeFileSync(path.join(root, 'home', host, '.pr-review', 'demo-backoffice-token'), 'made-up-token\n', { mode: 0o600 })
}

// Feature E2E on dev-vm: the plugin installed, and a made-up playwright-e2e to make worktrees from (it ignores .env, as the real one does).
export const featureE2eReady = (root, host = 'dev-vm') => {
  const git = gitIn(root)
  const origin = path.join(root, 'origin', 'anchor-g', 'playwright-e2e')
  mkdirSync(path.join(origin, 'dev-test-plans'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', origin])
  writeFileSync(path.join(origin, '.gitignore'), 'node_modules/\ntest-results*/\n.env\n')
  writeFileSync(path.join(origin, 'dev-test-plans', 'README.md'), 'Plans live here.\n')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-qm', 'First commit')
  const home = path.join(root, 'home', host)
  const plugin = path.join(home, '.claude', 'plugins', 'cache', 'dev-claude-plugins', 'qa-feature-e2e', '0.1.0')
  mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true })
  writeFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'feature-e2e', version: '0.1.0' }))
  writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'qa-feature-e2e@dev-claude-plugins': [{ scope: 'user', installPath: plugin, version: '0.1.0' }] } }))
  mkdirSync(path.join(home, '.pr-review'), { recursive: true })
  writeFileSync(path.join(home, '.pr-review', 'demo-accounts.json'), JSON.stringify({ vendors: [{ businessId: 'b-1', businessName: 'Agent Test', email: 'made-up-owner@example.com', password: 'made-up-password', members: [], contacts: [] }] }), { mode: 0o600 })
}
