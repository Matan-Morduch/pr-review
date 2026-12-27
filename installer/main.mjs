// ./install: what it does, in order. The work on the machine of the app is in worker.mjs.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addressOf, appFile, buildApp, dropApp, printOf } from './macApp.mjs'
import { again, FIRST_PORT, HELP, hostFor, Problem, readOptions, SSH_NAME } from './options.mjs'
import { checkTools, copyClone, copyData, hangUp, stopRunning, work } from './place.mjs'
import { ask, askYes, blue, bold, busy, choose, done, green, grey, quiet, red, say, took, warn } from './screen.mjs'
import { placesOf } from './worker.mjs'

const CLONE = path.resolve(import.meta.dirname, '..')
const IS_MAC = process.platform === 'darwin'
const THIS = IS_MAC ? 'this Mac' : 'this computer'
const DATA_WORDS = 'delete my data'

let options = null
let name = null
let places = null
let mayStop = true
let clean = async () => undefined
let stoppedText = 'Stopped. Nothing was changed.'

const command = (words) => again(name, words)
const nameOf = (host) => host ?? THIS
const addressAt = (port) => `http://localhost:${port}`

// ---------- what this computer knows about your copy
const stateFile = () => path.join(places.root, 'install.json')
const readState = () => {
  try {
    return JSON.parse(readFileSync(stateFile(), 'utf8'))
  } catch {
    return null
  }
}
const saveState = (state) => {
  mkdirSync(places.root, { recursive: true, mode: 0o700 })
  writeFileSync(`${stateFile()}.tmp`, JSON.stringify(state, null, 1), { mode: 0o600 })
  renameSync(`${stateFile()}.tmp`, stateFile())
}
const installedState = () => {
  const state = readState()
  if (!state) throw new Problem(`There is no copy installed from ${THIS}${name ? ` with the name ${name}` : ''}. Install one with: ${command()}`)
  return state
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Only one installer at a time for a copy. */
const onlyOne = () => {
  mkdirSync(places.root, { recursive: true, mode: 0o700 })
  const file = path.join(places.root, 'installer.pid')
  const other = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0
  if (other && other !== process.pid && other !== process.ppid && isAlive(other)) throw new Problem('Another ./install is working on this copy. Wait until it is done.')
  writeFileSync(file, String(process.pid))
  process.on('exit', () => {
    rmSync(file, { force: true })
    try {
      rmdirSync(places.root)
    } catch {
      return
    }
  })
}

// ---------- stopping
let stopping = false
const stopNow = async () => {
  if (stopping) return
  if (!mayStop) {
    quiet()
    say('One moment: this step must finish first.')
    return
  }
  stopping = true
  quiet()
  stopRunning()
  await clean().catch(() => undefined)
  await hangUp()
  say(`\n${stoppedText}`)
  process.exit(130)
}

/** Steps that belong together: Ctrl+C waits until they are over. */
const together = async (steps) => {
  mayStop = false
  try {
    return await steps()
  } finally {
    mayStop = true
  }
}

const git = (...args) =>
  new Promise((resolve) => execFile('git', ['-C', CLONE, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000 }, (error, out, err) => resolve({ code: error ? 1 : 0, out: out.trim(), err: err.trim() })))

const ownChanges = async () => (await git('status', '--porcelain', '--untracked-files=no')).out

const versionNow = async () => {
  const [commit, date, changed] = await Promise.all([git('rev-parse', 'HEAD'), git('log', '-1', '--format=%cI'), ownChanges()])
  return { commit: commit.out, date: date.out, changed: changed !== '', clone: CLONE }
}

const newId = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

const free = (bytes) => `${Math.round(bytes / 1024 ** 3)} GB free`

// ---------- the parts of an installation
const connectTo = async (host, { needsTools = true } = {}) => {
  busy(`Connecting to ${host}`)
  if (needsTools) await checkTools(host)
  const seen = await work(host, 'look', { name })
  quiet()
  done(`Connected to ${host}`, `${seen.system}, ${free(seen.freeBytes)}`)
  return seen
}

/** A port that is free where the app runs and, for a VM, also here, where the tunnel begins. `mine` is what this copy already uses. */
const choosePort = async (host, wanted, mine = []) => {
  let port = wanted
  for (;;) {
    const start = port
    for (const at of host === null ? [null] : [host, null]) if (!mine.some((own) => own.host === at && own.port === port)) port = (await work(at, 'freePort', { name, port })).port
    if (port === start) break
  }
  if (port === wanted) return port
  quiet()
  if (!options.yes && !(await askYes(`Port ${wanted} is in use. Take ${port}?`, stopNow))) throw new Problem(`Nothing was changed. Choose a port with: ${command('--port <number>')}`)
  if (options.yes) say(`  Port ${wanted} is in use, so it takes ${port}.`)
  return port
}

const putVersion = async (host) => {
  const id = newId()
  const version = await versionNow()
  clean = () => work(host, 'clean', { name })
  let since = Date.now()
  const lap = () => {
    const text = took(Date.now() - since)
    since = Date.now()
    return text
  }
  busy(host === null ? 'Installing the app' : `Copying the app to ${host}`)
  const { folder } = await work(host, 'prepare', { name, id })
  await copyClone(CLONE, host, folder)
  if (host !== null) busy(`Building the app on ${host}`)
  await work(host, 'build', { name, id, version }, (step) => {
    if (step !== 'installed' || host !== null) return
    quiet()
    done('Installed the app', lap())
    busy('Building the app')
  })
  quiet()
  done(host === null ? 'Built the app' : 'Copied the app there and built it', lap())
  return { id, version }
}

const machineNameOf = (host) => host ?? (IS_MAC ? 'This Mac' : os.hostname().split('.')[0])

const startVersion = async (host, id, port) => {
  busy('Starting the app')
  const started = await work(host, 'start', { name, id, port, machineName: machineNameOf(host), force: options.force })
  quiet()
  if (host === null && IS_MAC) done('It starts by itself when you log in')
  else if (!started.needsCommand) done(host === null ? 'It runs day and night' : 'It runs there day and night', `restarts with ${host === null ? 'this computer' : 'the VM'}`)
  else {
    warn(`It runs${host === null ? '' : ' there'}, but it stops when you log out. An administrator can change that. Run this once:`)
    say(`    ${host === null ? started.needsCommand : `ssh -t ${host} ${started.needsCommand}`}`)
  }
  return started
}

const openTunnel = async (host, port, build) => {
  busy('Opening the ssh tunnel')
  await work(null, 'tunnel', { name, host, port })
  const seen = await work(null, 'waitForPage', { name, port, build })
  quiet()
  if (!seen.answers) throw new Problem(`The app runs on ${host}, but the ssh tunnel to it does not work yet.${seen.last ? ` ssh said: ${seen.last}` : ''}\n  This Mac keeps trying by itself. See: ${command('status')}\n  The log: ${seen.log}`)
  done('This Mac keeps a private ssh tunnel to it', 'not open to the network')
}

const putApp = async (state) => {
  stoppedText = 'Stopped. The app itself is ready.'
  if (!IS_MAC || state.noApp) return
  const address = addressAt(state.port)
  const app = appFile(name)
  const opens = addressOf(app)
  const print = printOf(CLONE, address)
  if (opens === address && state.appPrint === print) return
  if (opens !== null && !state.appPrint && opens !== address) {
    say(`  ${path.basename(app, '.app')} in Applications opens ${opens || 'something else'}. It stays as it is.`)
    return
  }
  busy('Adding the app to Applications')
  const { problem } = await buildApp({ clone: CLONE, name, address })
  quiet()
  if (problem) {
    say(`  Not added to Applications: ${problem}`)
    say('  Everything works in the browser too.')
    return
  }
  saveState({ ...state, appPrint: print })
  done(`Added ${path.basename(app, '.app')} to Applications`)
}

const open = (address) => {
  if (options.noOpen) return
  const child = spawn(IS_MAC ? 'open' : 'xdg-open', [address], { stdio: 'ignore', detached: true })
  child.on('error', () => undefined)
  child.unref()
}

const askSshName = async () => {
  for (;;) {
    const typed = (await ask('What do you type after ssh to reach it?', stopNow)).replace(/^ssh\s+/, '')
    if (SSH_NAME.test(typed)) return typed
    if (!process.stdin.isTTY) throw new Problem('Say which machine: --on <ssh name>')
    say('  Write one name, such as dev-vm or me@dev-vm. No other options: those go into ~/.ssh/config.')
  }
}

const askWhere = async () => {
  if (options.on !== null) return hostFor(options.on, process.platform)
  if (options.yes) return null
  const chosen = await choose(
    'Where should it run?',
    [
      { name: IS_MAC ? 'On this Mac' : 'On this computer', text: 'Quickest to set up.', more: IS_MAC ? 'Works while the Mac is awake.' : 'Works while it is on.' },
      { name: 'On my dev VM', text: IS_MAC ? 'Works all night, also with the Mac closed.' : 'Works all night.', more: `You still open it on ${THIS}.` },
    ],
    `↑ ↓ to choose, ↵ to go on. You can move it later: ${command('move')}`,
    stopNow,
  )
  return chosen === 0 ? null : askSshName()
}

const needsMac = (host) => {
  if (host !== null && !IS_MAC) throw new Problem(`From Linux the app can only run on this computer: ${command('--on here')}\nOr run ./install on the VM itself, with --on here.`)
}

// ---------- the commands
const install = async () => {
  const known = readState()
  if (!options.pulled) say(bold(`Software Factory${name ? ` ${name}` : ''}`))
  if (known && options.on !== null && hostFor(options.on, process.platform) !== known.host) throw new Problem(`Your copy runs on ${nameOf(known.host)}. To take it elsewhere, with your data: ${command(`move --on ${options.on}`)}`)
  const host = known ? known.host : await askWhere()
  needsMac(host)
  if (known) say(`Your copy runs on ${nameOf(host)}. This puts the version of this folder there.`)
  const seen = host === null ? await work(null, 'look', { name }) : await connectTo(host)
  const before = known?.port ?? seen.port
  const mine = [...(before ? [{ host, port: before }] : []), ...(known ? [{ host: null, port: known.port }] : [])]
  const port = await choosePort(host, options.port ?? before ?? FIRST_PORT, mine)
  if (before) await work(host, 'busy', { name, port: before, force: options.force })
  if (!known && before) say(`  A copy of yours already runs ${host === null ? 'here' : 'there'}. This puts the version of this folder in its place.`)
  else if (!known && seen.hasData) say(`  Your data from before is still ${host === null ? 'here' : 'there'}, and the app uses it again.`)
  const { id } = await putVersion(host)

  const state = { ...(known ?? {}), host, port, noApp: options.pulled ? (known?.noApp ?? false) : options.noApp }
  await together(async () => {
    saveState(state)
    const { build } = await startVersion(host, id, port).catch((error) => {
      if (known) saveState(known)
      else rmSync(stateFile(), { force: true })
      throw error
    })
    if (host !== null) await openTunnel(host, port, build)
  })
  await putApp(state)

  const address = addressAt(port)
  say()
  if (known) {
    say(`${bold('Ready.')} ${address} ${host === null ? '' : grey(`(from ${host})`)}`)
    return
  }
  say(bold(options.noOpen ? 'Ready. Open the setup page:' : 'Ready. Opening the setup page…'))
  say(`${address}${options.noOpen ? '/?at=setup' : ''} ${host === null ? '' : grey(`(from ${host})`)}`)
  say(grey(['status', 'update', 'move', 'remove'].map(command).join('   ')))
  open(`${address}/?at=setup`)
}

const behindText = async (version) => {
  if (!version?.commit) return ''
  if ((await git('fetch', '-q', 'origin')).code !== 0) return 'could not ask GitHub for newer ones'
  const branch = (await git('rev-parse', '--abbrev-ref', 'origin/HEAD')).out || 'origin/main'
  const count = await git('rev-list', '--count', `${version.commit}..${branch}`)
  if (count.code !== 0) return ''
  return count.out === '0' ? 'the newest' : `${count.out} behind GitHub, get them with ${command('update')}`
}

const status = async () => {
  const state = installedState()
  const { host, port } = state
  const line = (label, isGood, text) => say(`${isGood === null ? ' ' : isGood ? green('✓') : red('✗')} ${label.padEnd(9)}${text}`)
  busy(`Asking ${nameOf(host)}`)
  const seen = await work(host, 'status', { name, port }).catch((error) => ({ problem: error.message }))
  const tunnel = host === null ? null : await work(null, 'tunnelStatus', { name, port })
  const { version } = seen
  const behind = await behindText(version)
  quiet()
  say(bold(`Software Factory${name ? ` ${name}` : ''}`))
  line('Runs on', null, nameOf(host))
  if (seen.problem) line('Machine', false, seen.problem)
  else {
    line('Version', null, version?.commit ? `${version.commit.slice(0, 7)} of ${version.date.slice(0, 10)}${version.changed ? ', with changes of your own' : ''}${behind ? ` · ${behind}` : ''}` : 'unknown')
    line('Service', seen.running, seen.running ? 'running' : `not running. Start it again with ${command()}`)
    line('Page', seen.answers, seen.answers ? 'answers' : `does not answer. Its log: ${seen.log}`)
    line('Data', null, seen.data)
  }
  if (tunnel) {
    const works = tunnel.build !== null && (seen.problem !== undefined || tunnel.build === seen.build)
    line('Tunnel', works, works ? 'open' : `${tunnel.running ? 'started, but the page does not come through' : 'not running'}. Its log: ${path.join(places.logs, 'tunnel.log')}`)
  }
  const app = IS_MAC ? addressOf(appFile(name)) : null
  if (app === addressAt(port)) line('Mac app', null, 'in Applications')
  line('Address', null, blue(addressAt(port)))
  return seen.running && seen.answers && (tunnel === null || tunnel.build === seen.build) ? 0 : 1
}

const pull = async () => {
  const changes = await ownChanges()
  if (changes) throw new Problem(`This folder has changes of its own, so it cannot take the newest version:\n${changes.split('\n').slice(0, 10).join('\n')}\n  Put them away with: git stash\n  Or install the folder as it is: ${command()}`)
  const branch = (await git('branch', '--show-current')).out
  const main = (await git('rev-parse', '--abbrev-ref', 'origin/HEAD')).out.replace(/^origin\//, '') || 'main'
  if (branch !== main) throw new Problem(`This folder is on ${branch || 'no branch'}, not on ${main}. Go there with: git switch ${main}`)
  const { code, err } = await git('pull', '--ff-only', '-q')
  if (code === 0) return
  if (/not possible to fast-forward|divergent/i.test(err)) throw new Problem(`This folder has commits of its own, so it cannot take the newest version.\n  To give them up: git reset --hard origin/${main}\n  Or install the folder as it is: ${command()}`)
  throw new Problem(`Could not get the newest version from GitHub: ${err.split('\n').at(-1)}`)
}

const update = async () => {
  const state = installedState()
  if (!options.pulled) {
    busy('Looking for a newer version')
    await pull()
    quiet()
    // The newer version may bring a newer installer.
    const child = spawn(process.execPath, [path.join(CLONE, 'installer', 'main.mjs'), ...process.argv.slice(2), '--pulled'], { stdio: 'inherit' })
    process.removeAllListeners('SIGINT')
    process.on('SIGINT', () => undefined)
    return new Promise((resolve) => child.on('close', (code) => resolve(code ?? 1)))
  }
  const now = await versionNow()
  const { version, running, answers } = await work(state.host, 'status', { name, port: state.port })
  if (version?.commit === now.commit && !version.changed && running && answers && !options.force) {
    done('You already have the newest version', `${now.commit.slice(0, 7)} of ${now.date.slice(0, 10)}`)
    return 0
  }
  return install()
}

const move = async () => {
  const state = installedState()
  const from = state.host
  needsMac('any')
  const to = options.on !== null ? hostFor(options.on, process.platform) : from === null ? await askSshName() : null
  if (to === from) throw new Problem(`Your copy already runs on ${nameOf(from)}`)
  say(bold(`Move Software Factory${name ? ` ${name}` : ''} from ${nameOf(from)} to ${nameOf(to)}`))
  say('  Your reviews, projects and settings go with it. The conversations of Claude stay on the machine')
  say(`  where they were: in a pull request you already started, choose Claude again. Other machines stay as they are.`)
  if (!options.yes && !(await askYes('Go on?', stopNow))) throw new Problem('Nothing was changed.')
  if (from !== null) await connectTo(from, { needsTools: false })
  if (to !== null) await connectTo(to)
  // The page keeps its port here: until now the app or its tunnel used it.
  const port = await choosePort(to, options.port ?? state.port, [{ host: null, port: state.port }])
  await work(from, 'busy', { name, port: state.port, force: options.force, everyRun: true })
  const { id } = await putVersion(to)
  await together(() => carry({ state, from, to, port, id }))
  await putApp(readState())
  say()
  say(`${bold('Ready.')} ${addressAt(port)} ${to === null ? '' : grey(`(from ${to})`)}`)
}

const carry = async ({ state, from, to, port, id }) => {
  const folder = path.basename(places.root)
  let build
  let received = {}
  busy('Stopping the old copy')
  const { snapshot } = await work(from, 'pause', { name, port: state.port, force: options.force }).catch(async (error) => {
    await work(to, 'undoReceive', { name, id }).catch(() => undefined)
    throw error
  })
  try {
    if (from !== null) await work(null, 'dropTunnel', { name })
    busy('Copying your data')
    const since = Date.now()
    await copyData(from, to, folder)
    received = await work(to, 'receive', { name, id, snapshot })
    quiet()
    done('Copied your data and checked it', took(Date.now() - since))
    if (received.kept) say(`  There was older data on ${nameOf(to)}. It is kept in ${received.kept}`)
    build = (await startVersion(to, id, port)).build
    if (to !== null) await openTunnel(to, port, build)
  } catch (error) {
    quiet()
    say(`${red('✗')} ${error.message}`)
    busy('Putting everything back')
    if (to !== null) await work(null, 'dropTunnel', { name }).catch(() => undefined)
    await work(to, 'undoReceive', { name, id, kept: received.kept }).catch(() => undefined)
    await work(from, 'resume', { name, port: state.port })
    if (from !== null) await work(null, 'tunnel', { name, host: from, port: state.port })
    quiet()
    throw new Problem(`The move did not work. Your copy runs on ${nameOf(from)} again, as before.`)
  }
  saveState({ ...state, host: to, port, movedFrom: [...new Set([...(state.movedFrom ?? []), from])] })
  busy('Switching the old copy off')
  const old = await work(from, 'retire', { name }).catch((error) => ({ problem: error.message }))
  quiet()
  if (old.problem) warn(`The old copy on ${nameOf(from)} is stopped, but it could not be taken away: ${old.problem}`)
  else done(`Switched off the old copy on ${nameOf(from)}`, `its data stays as a backup in ${old.backup}`)
}

const remove = async () => {
  const state = installedState()
  const { host, port } = state
  const what = `Remove Software Factory${name ? ` ${name}` : ''} from ${nameOf(host)}?`
  say(options.data ? 'This also deletes your reviews, projects and settings, and all backups of them. Nobody can bring them back.' : `Your reviews, projects and settings stay in ${host === null ? places.data : `~/${path.basename(places.root)}/data on ${host}`}`)
  if (options.data) {
    if ((await ask(`${what} Type: ${DATA_WORDS}`, stopNow)) !== DATA_WORDS) throw new Problem('Nothing was removed.')
  } else if (!options.yes && !(await askYes(what, stopNow))) throw new Problem('Nothing was removed.')
  busy('Removing it')
  await work(host, 'busy', { name, port, force: options.force })
  await together(async () => {
    const left = await work(host, 'remove', { name, data: options.data })
    if (host !== null) await work(null, 'dropTunnel', { name })
    const hasApp = IS_MAC && state.appPrint && addressOf(appFile(name)) === addressAt(port)
    if (hasApp) dropApp(name)
    const kept = []
    if (options.data) for (const old of state.movedFrom ?? []) await work(old, 'dropMoved', { name }).catch(() => kept.push(old))
    rmSync(stateFile(), { force: true })
    quiet()
    done(`Removed from ${nameOf(host)}`, hasApp ? 'and from Applications' : '')
    for (const old of kept) warn(`${nameOf(old)} did not answer. A backup from your move is still there: ~/${path.basename(places.root)}/data-before-move-…`)
    if (left.hasData) say(`  Your data: ${left.data}${host === null ? '' : ` on ${host}`}`)
    say(`  To install it again: ${command()}. If you do not want to, you can also delete ${CLONE}`)
  })
}

const run = async () => {
  options = readOptions(process.argv.slice(2))
  if (options.help) {
    say(HELP)
    return 0
  }
  name = options.name
  places = placesOf(name)
  if (options.command !== 'status') onlyOne()
  return { install, status, update, move, remove }[options.command]()
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stopNow)
try {
  process.exitCode = (await run()) ?? 0
} catch (error) {
  quiet()
  if (!stopping) say(`${red('✗')} ${error instanceof Problem ? error.message : `Something went wrong: ${error.message}`}`)
  process.exitCode = 1
} finally {
  if (!stopping) await hangUp()
}
