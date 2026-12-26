import { evidenceSkill, type PluginAnswer, type PluginState, pluginState } from '../src/review/walkthroughKind.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { allMachines, hostOfPr } from './machines.ts'
import { HttpError } from './store.ts'
import { runRemoteNode } from './vm.ts'

// Walkthrough "From the tests": the pr-test-evidence skill, a plugin of our own list that a machine may not have.
export const EVIDENCE_PLUGIN = 'leeor-pr-test-evidence@dev-claude-plugins'
const LIST = { name: 'dev-claude-plugins', source: 'anchor-g/dev-claude-plugins' }
const INSTALL_MS = 4 * 60_000

const LOOK = String.raw`
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process')
const claudeHome = path.join(os.homedir(), '.claude')
const json = (...at) => { try { return JSON.parse(fs.readFileSync(path.join(...at), 'utf8')) } catch { return null } }
const look = () => {
  const [entry] = json(claudeHome, 'plugins', 'installed_plugins.json')?.plugins?.[INPUT.plugin] ?? []
  const at = entry?.installPath
  const manifest = at ? json(at, '.claude-plugin', 'plugin.json') : null
  return { installed: Boolean(manifest), enabled: json(claudeHome, 'settings.json')?.enabledPlugins?.[INPUT.plugin] !== false, namespace: manifest?.name ?? null }
}
const answer = (value) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(value))
`

const LOOK_SCRIPT = `${LOOK}\nanswer(look())`

// "install" also turns on a plugin that is turned off. A list that is not known yet, or is older than the plugin, is fetched first.
const INSTALL_SCRIPT = String.raw`${LOOK}
const claude = (...args) => cp.spawnSync('claude', ['plugin', ...args], { encoding: 'utf8', timeout: 100000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
const install = () => claude('install', INPUT.plugin, '--scope', 'user')
let done = install()
if (done.status !== 0 && !done.error) {
  const known = json(claudeHome, 'plugins', 'known_marketplaces.json')?.[INPUT.list.name]
  const list = known ? claude('marketplace', 'update', INPUT.list.name) : claude('marketplace', 'add', INPUT.list.source)
  done = list.status === 0 ? install() : list
}
const words = done.error ? (done.error.code === 'ENOENT' ? 'claude is not installed there' : done.error.message) : (done.stderr || done.stdout || '').trim().slice(-300)
answer({ ...look(), failed: done.status === 0 ? null : words })
`

const nameOf = async (host: string): Promise<string> => (await allMachines()).find((machine) => machine.host === host)?.name ?? host

const lookOn = (host: string) => runRemoteNode<PluginAnswer>(LOOK_SCRIPT, { plugin: EVIDENCE_PLUGIN }, host)

export interface PluginView {
  machine: string
  state: PluginState
}

/** Reads two small files on the machine of the PR, and changes nothing. */
export const loadEvidencePlugin = async (ref: PrRef): Promise<PluginView> => {
  const host = hostOfPr(ref)
  return { machine: await nameOf(host), state: pluginState(await lookOn(host)) }
}

const installing = new Map<string, Promise<PluginAnswer>>()

const installOn = (host: string): Promise<PluginAnswer> => {
  const known = installing.get(host)
  if (known) return known
  const started = (async () => {
    const answer = await runRemoteNode<PluginAnswer & { failed: string | null }>(INSTALL_SCRIPT, { plugin: EVIDENCE_PLUGIN, list: LIST }, host, INSTALL_MS)
    if (answer.failed !== null || pluginState(answer) !== 'ready') throw new HttpError(502, `The plugin could not be installed on ${await nameOf(host)}${answer.failed ? `: ${answer.failed}` : ''}`)
    return answer
  })().finally(() => installing.delete(host))
  installing.set(host, started)
  return started
}

/** The skill to call on the machine of the PR. It installs the plugin only when you pressed the button that says so. */
export const readyEvidenceSkill = async (ref: PrRef, mayInstall: boolean): Promise<string> => {
  const host = hostOfPr(ref)
  const found = await lookOn(host)
  const state = pluginState(found)
  if (state === 'ready') return evidenceSkill(found.namespace)
  if (!mayInstall) throw new HttpError(409, `From the tests is ${state === 'off' ? 'turned off' : 'not installed'} on ${await nameOf(host)}`)
  return evidenceSkill((await installOn(host)).namespace)
}
