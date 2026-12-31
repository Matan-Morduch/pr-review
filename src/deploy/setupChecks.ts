// Setting up Deploy on its own page: which machine, which anchor-deployment folder, and whether a deploy could run there.

import type { OwnSecret } from '../lib/ownSecrets.ts'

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
  // The app can do it itself, with one fixed command on that machine.
  repair?: { kind: SetupRepair; label: string }
  // Something only a look at the machine solves: the words of a task for Claude.
  task?: string
  // A secret you type on the page.
  secret?: OwnSecret
}

export const SETUP_REPAIRS = ['mono', 'yarn', 'branch', 'install'] as const
export type SetupRepair = (typeof SETUP_REPAIRS)[number]

const parentOf = (folder: string) => folder.replace(/\/[^/]+\/?$/, '') || '/'

// The mono with the shortest path is the one people use; the others are copies inside other folders.
export const cloneTargetOf = (monos: readonly string[], folders: readonly string[]): string | null => {
  const mono = [...monos].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0]
  if (!mono) return null
  const target = `${parentOf(mono)}/anchor-deployment`
  return folders.includes(target) ? null : target
}

const check = (id: string, name: string, ok: boolean, fix: string, way: Pick<SetupCheck, 'repair' | 'task' | 'secret'> = {}): SetupCheck => ({ id, name, ok, fix: ok ? '' : fix, ...(ok ? {} : way) })
const repair = (kind: SetupRepair, label: string) => ({ repair: { kind, label } })

export const setupChecks = (facts: SetupFacts, machine: string, dir: string): SetupCheck[] => {
  const machineWide = [
    check('mono', 'The mono folder is next to it', facts.mono, `It is not in ${parentOf(dir)}/mono on ${machine}. The app reads it to see what is in production.`, repair('mono', 'Copy it from GitHub')),
    check('login', 'Your settings there load without errors', facts.login, `~/.zshrc on ${machine} gives an error.`, { task: `On ${machine}, ~/.zshrc gives an error when a login zsh reads it (zsh -lic true). Find the reason and fix it, and keep everything else in that file.` }),
    check('yarn', 'yarn is installed', facts.yarn, `yarn is not on ${machine}.`, repair('yarn', 'Install yarn')),
    check('slack', 'Slack token is set', facts.slack, `${machine} has none yet. Ask your team for the token. A deploy posts to #production-updates with it.`, { secret: 'deploy-slack' }),
    check('github', 'GitHub login works', facts.gh.ok, `${facts.gh.reason ?? 'GitHub login does not work.'} A deploy on ${machine} reads GitHub with it.`),
  ]
  if (!facts.checkout) return [check('folder', 'anchor-deployment is there', false, `${dir} on ${machine} is not a copy of a repository. Press Clone it, or type the right folder.`), ...machineWide]
  const changed = facts.changed ?? []
  return [
    check('folder', 'anchor-deployment is there', true, ''),
    check('branch', 'It is on the branch production', facts.branch === 'production', `It is on ${facts.branch ?? 'no branch'}.`, facts.changed?.length === 0 ? repair('branch', 'Go to production') : {}),
    check('clean', 'Nobody left changes in it', facts.changed !== null && changed.length === 0, facts.changed === null ? `git status fails in ${dir}.` : `These files in ${dir} are changed: ${changed.slice(0, 5).join(', ')}`, changed.length > 0 ? { task: `On ${machine}, the folder ${dir} has changes that are not committed: ${changed.slice(0, 5).join(', ')}. Find out what they are for and tell me before you undo or commit anything. A deploy needs this folder clean.` } : {}),
    check('fetch', 'It can read GitHub', facts.fetched, `git fetch fails in ${dir}. Check that ${machine} can reach GitHub with git.`),
    check(
      'ahead',
      'It has no commits that are not on GitHub',
      facts.ahead === 0,
      facts.ahead === null ? 'The branch production could not be read from GitHub. Press Check to try again.' : `${facts.ahead} commits in ${dir} are not on GitHub, and a deploy would push them.`,
      facts.ahead ? { task: `On ${machine}, the folder ${dir} has ${facts.ahead} commits on production that are not on GitHub. Find out what they are and tell me before you remove or push anything. A deploy would push them.` } : {},
    ),
    check('lifecycle', 'It can run a deploy', facts.lifecycle, `The deploy command (lifecycle) is not in ${dir}/package.json. Is this the anchor-deployment folder?`),
    check('installed', 'Its packages are installed', facts.installed, `The packages of ${dir} are missing.`, repair('install', 'Install them')),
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
