// "claude plugin …" on a made-up machine: its own list knows one plugin, and installing it writes the files the real command writes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { log } from './lib.mjs'

const LIST = 'dev-claude-plugins'
const KNOWN = { [`leeor-pr-test-evidence@${LIST}`]: 'pr-test-evidence' }
const read = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}
const write = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}

export const plugin = (args) => {
  log({ to: 'claude-plugin', args })
  const home = path.join(process.env.HOME, '.claude')
  const lists = path.join(home, 'plugins', 'known_marketplaces.json')
  // What the made-up lists offer now, written by a test.
  const newest = read(path.join(home, 'plugins', 'newest.json'))
  if (args[0] === 'marketplace' && args[1] === 'update' && newest.fails) {
    console.error(newest.fails)
    return 1
  }
  if (args[0] === 'update') {
    const file = path.join(home, 'plugins', 'installed_plugins.json')
    const known = read(file)
    const places = (known.plugins?.[args[1]] ?? []).map((place) => (place.scope === 'user' ? { ...place, version: newest[args[1]] ?? place.version } : place))
    write(file, { ...known, plugins: { ...known.plugins, [args[1]]: places } })
    return 0
  }
  if (args[0] === 'marketplace') {
    if (args[1] === 'add') write(lists, { ...read(lists), [LIST]: { source: { source: 'github', repo: args[2] } } })
    return 0
  }
  const [, id] = args
  if (args[0] !== 'install' || !KNOWN[id] || !read(lists)[LIST]) {
    console.error(`Failed to install plugin "${id}": not found in marketplace "${LIST}"`)
    return 1
  }
  const installPath = path.join(home, 'plugins', 'cache', LIST, id.split('@')[0], '0.1.0')
  write(path.join(installPath, '.claude-plugin', 'plugin.json'), { name: KNOWN[id], version: '0.1.0' })
  const installed = path.join(home, 'plugins', 'installed_plugins.json')
  write(installed, { version: 2, plugins: { ...read(installed).plugins, [id]: [{ scope: 'user', installPath, version: '0.1.0' }] } })
  const settings = path.join(home, 'settings.json')
  write(settings, { ...read(settings), enabledPlugins: { ...read(settings).enabledPlugins, [id]: true } })
  return 0
}
