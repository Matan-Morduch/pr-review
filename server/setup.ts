import { hostname } from 'node:os'
import path from 'node:path'
import { type AppPlace, type ComputerFacts, placeOfApp } from '../src/factory/setup/computer.ts'
import { type ClaudeTools, readClaudeTools } from '../src/factory/setup/claudeTools.ts'
import { changedSetup, opensByItself, readSetup, type SetupState, type StepId, startStep, type ToDo, toDoAfterSetup } from '../src/factory/setup/setupState.ts'
import { publicConfig } from './hub.ts'
import { addBugSkills, allMachines, DEFAULT_MACHINE } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { GH_LOGGED_IN, MACHINE_NAME, MISSING_SKILLS, repoRoot, runRemoteNode, SSH_HOST } from './vm.ts'

const FILE = path.join(DATA_DIR, 'setup.json')
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const KEPT_MS = 60_000
const COMPUTER_TIMEOUT_MS = 60_000
// Claude Code starts every connection it has before it answers.
const TOOLS_TIMEOUT_MS = 120_000

// Only the installer sets it. Without it the setup never opens by itself and Work never asks to finish it.
const isInstalled = () => process.env.PR_REVIEW_INSTALLED === '1'

export interface SetupView {
  installed: boolean
  opens: boolean
  state: SetupState
  start: StepId
  place: AppPlace
  repo: string
  // The owner's first name, once it is saved (data/config.json).
  owner: string | null
  linear: boolean
  toDo: ToDo[]
}

const placeNow = () => placeOfApp({ host: SSH_HOST, name: MACHINE_NAME, appOn: hostname().replace(/\.local$/, '') })

const ownerName = async (): Promise<string | null> => {
  const name = ((await readJson(path.join(DATA_DIR, 'config.json'))) as { owner?: { name?: unknown } } | null)?.owner?.name
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

const viewOf = async (state: SetupState): Promise<SetupView> => {
  const [owner, { linear }] = await Promise.all([ownerName(), publicConfig()])
  const installed = isInstalled()
  return { installed, opens: opensByItself(installed, state), state, start: startStep(state), place: placeNow(), repo: REPO, owner, linear, toDo: toDoAfterSetup(installed, state, linear) }
}

let writing: Promise<unknown> = Promise.resolve()
const change = (body: Record<string, unknown>): Promise<SetupState> => {
  const next = writing.then(async () => {
    const state = changedSetup(readSetup(await readJson(FILE)), body, new Date().toISOString())
    await writeJson(FILE, state)
    return state
  })
  writing = next.catch(() => undefined)
  return next
}

// Reads only. The commands run in the shell that Claude runs in, so what is found here is found there.
export const COMPUTER_SCRIPT = String.raw`
const { execFile } = require('child_process')
const os = require('os')
const sh = (command, arg) => new Promise((resolve) => execFile('bash', ['-lc', command, arg || 'bash'], { encoding: 'utf8', timeout: 25000 }, (error, stdout) => resolve(error ? null : stdout.trim())))
const json = (text) => { try { return JSON.parse(text) } catch { return null } }
const github = async () => {
  if ((await sh('command -v gh')) === null) return { installed: false, signedIn: false, login: null, name: null, canRead: false }
  if ((await sh(${JSON.stringify(GH_LOGGED_IN)})) === null) return { installed: true, signedIn: false, login: null, name: null, canRead: false }
  const [user, repo] = await Promise.all([sh('gh api user'), sh('gh api "repos/$0"', INPUT.repo)])
  const { login, name } = json(user) || {}
  const full = (json(repo) || {}).full_name
  return { installed: true, signedIn: true, login: login || null, name: name || null, canRead: typeof full === 'string' && full.toLowerCase() === INPUT.repo.toLowerCase() }
}
const claude = async () => {
  if ((await sh('command -v claude')) === null) return { installed: false, signedIn: false }
  return { installed: true, signedIn: !/"loggedIn":\s*false/.test((await sh('claude auth status 2>/dev/null; true')) || '') }
}
Promise.all([github(), claude()]).then(([gh, claude]) => process.stdout.write('\n@@RESULT@@' + JSON.stringify({ gh, claude, home: os.homedir(), missingSkills: ${MISSING_SKILLS} })))
`

const TOOLS_SCRIPT = String.raw`
const { execFile } = require('child_process')
execFile('bash', ['-lc', 'claude mcp list 2>/dev/null'], { encoding: 'utf8', timeout: 110000, cwd: INPUT.folder || undefined }, (error, stdout) => {
  const listing = String(stdout || '').split('\n').filter((line) => /linear|slack/i.test(line)).join('\n')
  process.stdout.write('\n@@RESULT@@' + JSON.stringify({ listing, answered: !error }))
})
`

const checkComputer = async (): Promise<ComputerFacts> => {
  const [found, { root }, machines] = await Promise.all([runRemoteNode<Pick<ComputerFacts, 'gh' | 'claude' | 'home' | 'missingSkills'>>(COMPUTER_SCRIPT, { repo: REPO }, SSH_HOST, COMPUTER_TIMEOUT_MS), repoRoot(REPO, SSH_HOST), allMachines()])
  return { ...found, repo: REPO, repoFolder: root, chosenFolder: machines.find((machine) => machine.id === DEFAULT_MACHINE)?.repoFolder ?? null }
}

const checkTools = async (): Promise<ClaudeTools> => {
  const folder = await repoRoot(REPO, SSH_HOST).then(({ root }) => root, () => null)
  const { listing, answered } = await runRemoteNode<{ listing: string; answered: boolean }>(TOOLS_SCRIPT, { folder }, SSH_HOST, TOOLS_TIMEOUT_MS)
  if (!answered) throw new HttpError(502, 'Claude Code did not list its connections')
  return readClaudeTools(listing)
}

// Two pages that ask at once share one answer, and a good answer is kept for a minute.
const kept = <T>(check: () => Promise<T>) => {
  let last: { at: number; answer: Promise<T> } | null = null
  const ask = (fresh: boolean): Promise<T> => {
    if (!fresh && last && Date.now() - last.at < KEPT_MS) return last.answer
    const mine = { at: Date.now(), answer: check() }
    last = mine
    mine.answer.catch(() => {
      if (last === mine) last = null
    })
    return mine.answer
  }
  return { ask, forget: () => (last = null) }
}
const computer = kept(checkComputer)
const tools = kept(checkTools)

const said = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work
  } catch (error) {
    throw error instanceof HttpError ? error : new HttpError(502, `${MACHINE_NAME} could not be checked: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export const setupRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  const fresh = url.searchParams.get('fresh') === '1'
  if (url.pathname === '/setup' && method === 'GET') return viewOf(readSetup(await readJson(FILE)))
  if (url.pathname === '/setup' && method === 'PUT') return viewOf(await change(await body()))
  if (url.pathname === '/setup/computer' && method === 'GET') return said(computer.ask(fresh))
  if (url.pathname === '/setup/claude-tools' && method === 'GET') return said(tools.ask(fresh))
  if (url.pathname === '/setup/bug-skills' && method === 'POST') {
    await body()
    return addBugSkills({ machine: DEFAULT_MACHINE }).finally(computer.forget)
  }
  throw new HttpError(404, 'Unknown setup route')
}
