// Setting up Deploy on its own page: which machine, which anchor-deployment folder, and whether a deploy could run there.

export const DEPLOYMENT_REPO = 'anchor-g/anchor-deployment'

// What the machine has: anchor-deployment checkouts and mono checkouts found in its home folder.
export interface SetupLook {
  machine: string
  folders: string[]
  monos: string[]
  // Where Clone it puts the repository: next to mono, because lifecycle and the app read ../mono.
  cloneTo: string | null
}

// What the check script found in one folder on the machine. `gh` is null when gh is not installed.
export interface SetupFacts {
  checkout: boolean
  branch: string | null
  changed: string[] | null
  fetched: boolean
  ahead: number | null
  mono: boolean
  lifecycle: boolean
  installed: boolean
  yarn: boolean
  login: boolean
  slack: boolean
  gh: { ok: boolean; reason: string | null }
}

export interface SetupCheck {
  id: string
  name: string
  ok: boolean
  // What to do when it is not ok, in words a person can follow.
  fix: string
}

const parentOf = (folder: string) => folder.replace(/\/[^/]+\/?$/, '') || '/'

// The mono with the shortest path is the one people use; the others are copies inside other folders.
export const cloneTargetOf = (monos: readonly string[], folders: readonly string[]): string | null => {
  const mono = [...monos].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0]
  if (!mono) return null
  const target = `${parentOf(mono)}/anchor-deployment`
  return folders.includes(target) ? null : target
}

const check = (id: string, name: string, ok: boolean, fix: string): SetupCheck => ({ id, name, ok, fix: ok ? '' : fix })

export const setupChecks = (facts: SetupFacts, machine: string, dir: string): SetupCheck[] => {
  const machineWide = [
    check('mono', 'The mono folder is next to it', facts.mono, `Clone anchor-g/mono to ${parentOf(dir)}/mono on ${machine}. The app reads it to see what is in production.`),
    check('login', 'A terminal starts there without errors', facts.login, `~/.zshrc on ${machine} gives an error. Run zsh -l there to see it, and fix it.`),
    check('yarn', 'yarn is installed', facts.yarn, `Install yarn on ${machine}: npm install -g yarn`),
    check('slack', 'Slack token is set', facts.slack, `Add export SLACK_REPORTER_TOKEN=… to ~/.zshrc on ${machine}. Ask your team for the token. A deploy posts to #production-updates with it.`),
    check('github', 'GitHub login works', facts.gh.ok, `${facts.gh.reason ?? 'GitHub login does not work.'} Run gh auth login on ${machine}, or set GH_TOKEN in ~/.zshrc there.`),
  ]
  if (!facts.checkout) return [check('folder', 'anchor-deployment is there', false, `${dir} on ${machine} is not a copy of a repository. Press Clone it, or type the right folder.`), ...machineWide]
  const changed = facts.changed ?? []
  return [
    check('folder', 'anchor-deployment is there', true, ''),
    check('branch', 'It is on the branch production', facts.branch === 'production', `It is on ${facts.branch ?? 'no branch'}. Run: git -C ${dir} checkout production`),
    check('clean', 'Nobody left changes in it', facts.changed !== null && changed.length === 0, facts.changed === null ? `git status fails in ${dir}.` : `Commit or undo these changes in ${dir}: ${changed.slice(0, 5).join(', ')}`),
    check('fetch', 'It can read GitHub', facts.fetched, `git fetch fails in ${dir}. Check that ${machine} can reach GitHub with git.`),
    check(
      'ahead',
      'It has no commits that are not on GitHub',
      facts.ahead === 0,
      facts.ahead === null ? 'The branch production could not be read from GitHub. Press Check to try again.' : `${facts.ahead} commits in ${dir} are not on GitHub, and a deploy would push them. Push them or remove them first.`,
    ),
    check('lifecycle', 'It can run a deploy', facts.lifecycle, `The deploy command (lifecycle) is not in ${dir}/package.json. Is this the anchor-deployment folder?`),
    check('installed', 'Its packages are installed', facts.installed, `Run: cd ${dir} && yarn install`),
    ...machineWide,
  ]
}

export const allPass = (checks: readonly SetupCheck[]): boolean => checks.length > 0 && checks.every((one) => one.ok)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [])

// The script's answer, read defensively: whatever is missing counts as not ok.
export const factsFrom = (raw: unknown): SetupFacts => {
  const given = isObject(raw) ? raw : {}
  const gh = isObject(given.gh) ? given.gh : {}
  return {
    checkout: given.checkout === true,
    branch: typeof given.branch === 'string' ? given.branch : null,
    changed: Array.isArray(given.changed) ? strings(given.changed) : null,
    fetched: given.fetched === true,
    ahead: typeof given.ahead === 'number' ? given.ahead : null,
    mono: given.mono === true,
    lifecycle: given.lifecycle === true,
    installed: given.installed === true,
    yarn: given.yarn === true,
    login: given.login === true,
    slack: given.slack === true,
    gh: {
      ok: gh.ok === true,
      reason: typeof gh.reason === 'string' ? gh.reason : null,
    },
  }
}

export const lookFrom = (machine: string, raw: unknown): SetupLook => {
  const given = isObject(raw) ? raw : {}
  const folders = strings(given.folders)
  const monos = strings(given.monos)
  return { machine, folders, monos, cloneTo: cloneTargetOf(monos, folders) }
}

// Half-made choices on the setup page, kept in this browser until the check passes.
export interface SetupDraft {
  machine: string
  path: string
}

export const draftFrom = (raw: unknown): SetupDraft | null => {
  if (!isObject(raw) || typeof raw.machine !== 'string' || typeof raw.path !== 'string') return null
  return { machine: raw.machine, path: raw.path }
}
