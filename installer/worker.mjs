// Runs on the machine where the app runs: this Mac, or a VM over ssh. It reaches the VM as text on the input of node,
// so this file imports nothing but Node itself. `main.mjs` adds the last line, which calls `work`.
import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, symlinkSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'

const KEEP_VERSIONS = 3
const KEEP_BACKUPS = 10
const PAGE_ANSWERS_WITHIN_MS = (Number(process.env.SOFTWARE_FACTORY_WAIT_SECONDS) || 60) * 1000
const PORTS_TO_TRY = 50
const EMPTY_LOG_ABOVE = 5_000_000

class Refused extends Error {}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

/** Every file and name of one copy. A second copy (--name) shares nothing with the first. */
export const placesOf = (name, home = os.homedir()) => {
  const suffix = name ? `-${name}` : ''
  const root = path.join(home, `.software-factory${suffix}`)
  const agents = path.join(home, 'Library', 'LaunchAgents')
  const label = `local.software-factory${suffix}`
  const unit = `software-factory${suffix}.service`
  return {
    root, label, unit,
    versions: path.join(root, 'versions'), current: path.join(root, 'current'), data: path.join(root, 'data'), backups: path.join(root, 'backups'), logs: path.join(root, 'logs'),
    agent: path.join(agents, `${label}.plist`), tunnelLabel: `${label}.tunnel`, tunnelAgent: path.join(agents, `${label}.tunnel.plist`),
    unitFile: path.join(home, '.config', 'systemd', 'user', unit),
  }
}

export const appEnvironment = ({ port, machineName, searchPath }) => ({
  PATH: searchPath,
  PR_REVIEW_HOST: '127.0.0.1',
  PR_REVIEW_PORT: String(port),
  PR_REVIEW_SSH_HOST: 'local',
  PR_REVIEW_MACHINE_NAME: machineName,
  PR_REVIEW_INSTALLED: '1',
})

const plistOf = ({ label, program, folder, environment, log, waitSeconds }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${program.map((word) => `    <string>${xml(word)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key><string>${xml(folder)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(environment).map(([key, value]) => `    <key>${xml(key)}</key><string>${xml(value)}</string>`).join('\n')}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>${waitSeconds}</integer>
  <key>ExitTimeOut</key><integer>10</integer>
  <key>AbandonProcessGroup</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`

const appProgram = (node, places) => [node, path.join(places.current, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview']

export const appPlist = ({ places, node, ...rest }) =>
  plistOf({ label: places.label, program: appProgram(node, places), folder: places.current, environment: appEnvironment(rest), log: path.join(places.logs, 'app.log'), waitSeconds: 10 })

// The app and its page belong to one person, so the tunnel ends on 127.0.0.1 on both sides. No shared connection
// (ControlPath): the tunnel must not end because a terminal closed.
export const tunnelArguments = (host, port) => [
  '-N', '-T',
  '-o', 'BatchMode=yes',
  '-o', 'ExitOnForwardFailure=yes',
  '-o', 'ServerAliveInterval=15',
  '-o', 'ServerAliveCountMax=3',
  '-o', 'ConnectTimeout=20',
  '-o', 'ControlMaster=no',
  '-o', 'ControlPath=none',
  '-L', `127.0.0.1:${port}:127.0.0.1:${port}`,
  host,
]

export const tunnelPlist = ({ places, ssh, host, port, searchPath }) =>
  plistOf({ label: places.tunnelLabel, program: [ssh, ...tunnelArguments(host, port)], folder: places.root, environment: { PATH: searchPath }, log: path.join(places.logs, 'tunnel.log'), waitSeconds: 15 })

const quoted = (text) => `"${String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`

// KillMode=process: a run of Claude goes on while the app restarts, and the app follows it again afterwards.
// CPUWeight: above the group of a project with priority High (1000, src/hub/cpuShare.ts), so the page answers while every project is busy.
export const appUnit = ({ places, node, ...rest }) => `[Unit]
Description=Software Factory
StartLimitIntervalSec=0

[Service]
WorkingDirectory=${places.current.replace(/%/g, '%%')}
${Object.entries(appEnvironment(rest)).map(([key, value]) => `Environment=${quoted(`${key}=${value}`)}`).join('\n')}
ExecStart=${appProgram(node, places).map((word) => quoted(word).replace(/\$/g, '$$$$')).join(' ')}
Restart=always
RestartSec=5
KillMode=process
CPUWeight=10000
TimeoutStopSec=10

[Install]
WantedBy=default.target
`

// fnm makes a folder per terminal and removes it later; a project's own tools have no place in a service.
const isLasting = (folder) => folder.startsWith('/') && !/fnm_multishells|\/node_modules\//.test(folder)
export const searchPathOf = (nodeFolder, ...lists) => [...new Set([nodeFolder, ...lists.flatMap((list) => list.split(':')).filter(isLasting)])].join(':')

/** Which of these versions go: the newest ones stay, and always the ones named in `keep`. */
export const versionsToDrop = (ids, keep, count = KEEP_VERSIONS) => {
  const others = ids.filter((id) => !keep.includes(id)).sort().reverse()
  return others.slice(Math.max(0, count - keep.filter((id) => ids.includes(id)).length))
}

/** The runs a restart loses. The same rule as scripts/pending-runs.py: all others go on, and the app follows them again. */
export const lostByRestart = (runs) => runs.filter((run) => !run.survivesRestart)

const listed = (folder) => {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

const running = new Set()
const stopAll = () => {
  for (const child of running) {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
  }
}

const run = (file, args, { cwd, env = process.env, log, timeoutMs } = {}) =>
  new Promise((resolve) => {
    const output = log ? openSync(log, 'a', 0o600) : 'pipe'
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', output, output] })
    running.add(child)
    let out = ''
    let err = ''
    child.stdout?.on('data', (chunk) => (out += chunk))
    child.stderr?.on('data', (chunk) => (err += chunk))
    const timer = timeoutMs ? setTimeout(() => child.kill('SIGKILL'), timeoutMs) : null
    const end = (code, text) => {
      if (timer) clearTimeout(timer)
      running.delete(child)
      resolve({ code, out, err: text ?? err })
    }
    child.on('error', (error) => end(127, error.message))
    child.on('close', (code) => end(code ?? 1))
  })

const findIn = (searchPath, tool) => {
  for (const folder of searchPath.split(':')) {
    try {
      accessSync(path.join(folder, tool), constants.X_OK)
      return path.join(folder, tool)
    } catch {
      continue
    }
  }
  return null
}

const MARK = '@@PATH@@'
const loginPath = async () => {
  const { out } = await run(process.env.SHELL || '/bin/bash', ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`], { timeoutMs: 10_000 })
  return out.split(MARK)[1] ?? ''
}

// The name a person's tool gave this Node (such as /opt/homebrew/bin/node) outlives an update of Node; its real folder does not.
const lastingNode = (searchPath) => {
  const real = realpathSync(process.execPath)
  const named = searchPath.split(':').filter(isLasting).map((folder) => path.join(folder, 'node')).find((file) => existsSync(file) && realpathSync(file) === real)
  return named ?? process.execPath
}

const tools = async () => {
  const login = await loginPath()
  const all = `${process.env.PATH ?? ''}:${login}`
  const node = lastingNode(all)
  return { node, searchPath: searchPathOf(path.dirname(node), login, process.env.PATH ?? '') }
}

const isMac = async () => (await run('uname', ['-s'])).out.trim() === 'Darwin'

const oneLine = ({ out, err }) => (err || out).trim().split('\n').at(-1)?.slice(0, 200) || 'no reason given'

// ---------- macOS: launchd
const domain = () => `gui/${process.getuid()}`
const agentLoaded = async (label) => (await run('launchctl', ['print', `${domain()}/${label}`])).code === 0

const unloadAgent = async (label) => {
  await run('launchctl', ['bootout', `${domain()}/${label}`])
  for (let turn = 0; turn < 100 && (await agentLoaded(label)); turn += 1) await wait(200)
}

const loadAgent = async (label, file) => {
  let answer
  // Right after a stop launchd can still be busy with the old one, and says "Input/output error".
  for (let turn = 0; turn < 5; turn += 1) {
    answer = await run('launchctl', ['bootstrap', domain(), file])
    if (answer.code === 0 || (await agentLoaded(label))) return
    await wait(1000)
  }
  throw new Refused(`macOS did not start ${label}: ${oneLine(answer)}`)
}

const putAgent = async (label, file, text) => {
  await unloadAgent(label)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  await loadAgent(label, file)
}

const dropAgent = async (label, file) => {
  if (!existsSync(file) && !(await agentLoaded(label))) return
  await unloadAgent(label)
  rmSync(file, { force: true })
}

// ---------- Linux: systemd. Over ssh the address of the user's own systemd may be missing.
const systemctl = (...args) => run('systemctl', ['--user', ...args], { env: { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid()}` } })
const mustSystemctl = async (...args) => {
  const answer = await systemctl(...args)
  if (answer.code !== 0) throw new Refused(`systemctl --user ${args.join(' ')} did not work: ${oneLine(answer)}`)
}

const lingers = async (user) => (await run('loginctl', ['show-user', user, '--property=Linger'])).out.trim() === 'Linger=yes'

// Without linger Linux stops a person's services when they log out, and does not start them with the machine.
const keepAfterLogout = async () => {
  const user = os.userInfo().username
  if (await lingers(user)) return null
  await run('loginctl', ['enable-linger', user], { timeoutMs: 10_000 })
  return (await lingers(user)) ? null : `sudo loginctl enable-linger ${user}`
}

// ---------- the app as a service
const service = async (places) => {
  if (await isMac()) {
    return {
      file: places.agent,
      text: (settings) => appPlist({ places, ...settings }),
      put: (text) => putAgent(places.label, places.agent, text),
      stop: () => unloadAgent(places.label),
      start: () => loadAgent(places.label, places.agent),
      drop: () => dropAgent(places.label, places.agent),
      isRunning: async () => /state = running/.test((await run('launchctl', ['print', `${domain()}/${places.label}`])).out),
      afterStart: async () => null,
    }
  }
  return {
    file: places.unitFile,
    text: (settings) => appUnit({ places, ...settings }),
    put: async (text) => {
      mkdirSync(path.dirname(places.unitFile), { recursive: true })
      writeFileSync(places.unitFile, text)
      await mustSystemctl('daemon-reload')
      await mustSystemctl('enable', places.unit)
      await mustSystemctl('restart', places.unit)
    },
    stop: () => systemctl('stop', places.unit),
    start: () => mustSystemctl('start', places.unit),
    drop: async () => {
      if (!existsSync(places.unitFile)) return
      await systemctl('disable', '--now', places.unit)
      rmSync(places.unitFile, { force: true })
      await systemctl('daemon-reload')
    },
    isRunning: async () => (await systemctl('is-active', places.unit)).out.trim() === 'active',
    afterStart: keepAfterLogout,
  }
}

// ---------- versions
const currentVersion = (places) => {
  try {
    return path.basename(readlinkSync(places.current))
  } catch {
    return null
  }
}

// A copy that another of your computers put here: its port is in its service.
const portIn = (file) => {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const port = text.match(/PR_REVIEW_PORT(?:<\/key><string>|=)(\d+)/)?.[1]
  return port ? Number(port) : null
}

const about = (places, id) => {
  try {
    return JSON.parse(readFileSync(path.join(places.versions, id, 'version.json'), 'utf8'))
  } catch {
    return id ? { id } : null
  }
}

const switchTo = (places, id) => {
  const next = `${places.current}.next`
  rmSync(next, { force: true })
  symlinkSync(path.join('versions', id), next)
  renameSync(next, places.current)
}

const buildIdOf = (places, id) => {
  try {
    return readFileSync(path.join(places.versions, id, 'dist', 'build-id.txt'), 'utf8').trim()
  } catch {
    return null
  }
}

const ask = async (port, route, timeoutMs = 5000) => (await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(timeoutMs) })).json()

/** The build that answers on this port now, or null. */
const answering = async (port) => {
  try {
    return (await ask(port, '/api/version')).build ?? null
  } catch {
    return null
  }
}

const waitForBuild = async (port, build, withinMs = PAGE_ANSWERS_WITHIN_MS) => {
  if (!build) return false
  const until = Date.now() + withinMs
  while (Date.now() < until) {
    if ((await answering(port)) === build) return true
    await wait(500)
  }
  return false
}

const answersWith = async (port, build) => build !== null && (await answering(port)) === build

const isTaken = (port) => {
  const answers = (address) =>
    new Promise((resolve) => {
      const socket = connect({ port, host: address })
      const end = (taken) => (socket.destroy(), resolve(taken))
      socket.setTimeout(1000, () => end(false))
      socket.once('connect', () => end(true))
      socket.once('error', () => end(false))
    })
  const cannotListen = () =>
    new Promise((resolve) => {
      const server = createServer()
      server.once('error', () => resolve(true))
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(false)))
    })
  return Promise.all([answers('127.0.0.1'), answers('::1')]).then((taken) => taken.includes(true) || cannotListen())
}

const shortLog = (file) => {
  try {
    if (lstatSync(file).size > EMPTY_LOG_ABOVE) renameSync(file, `${file}.old`)
  } catch {
    return
  }
}

const activeRuns = async (places, port) => {
  const app = await service(places)
  if (!(await app.isRunning())) return []
  try {
    return (await ask(port, '/api/runs/active', 15_000)).runs
  } catch (error) {
    // Nobody listens: the app is broken and follows nothing, and an update may be what repairs it.
    if (!(await isTaken(port))) return []
    throw new Refused(`The app runs but does not say what Claude is doing now (${error.message}). Try again in a minute, or add --force.`)
  }
}

const refuseWhileBusy = async (places, { port, force, everyRun }) => {
  if (force || !existsSync(places.current)) return
  const runs = await activeRuns(places, port)
  const reasons = everyRun ? runs : lostByRestart(runs)
  if (reasons.length === 0) return
  const list = reasons.map((run) => `  ${run.key} (${run.kind}), since ${run.startedAt}`).join('\n')
  throw new Refused(`Claude is working, and that work would be lost:\n${list}\nWait until it is done, or stop it under Activity in the app. Then run the same command again.`)
}

const makePrivate = (folder) => mkdirSync(folder, { recursive: true, mode: 0o700 })

const clearHalfDone = (places) => {
  for (const name of listed(places.versions)) if (name.endsWith('.partial')) rmSync(path.join(places.versions, name), { recursive: true, force: true })
  rmSync(path.join(places.root, 'incoming'), { recursive: true, force: true })
}

const backUp = async (places) => {
  if (listed(places.data).length === 0) return null
  makePrivate(places.backups)
  const file = path.join(places.backups, `data-${stamp()}.tar.gz`)
  const answer = await run('tar', ['-czf', file, '--exclude=data/typeindex', '--exclude=data/media', '-C', places.root, 'data'])
  if (answer.code !== 0) {
    rmSync(file, { force: true })
    throw new Refused(`The backup of your data did not work: ${oneLine(answer)}`)
  }
  const old = listed(places.backups).filter((name) => /^data-.*\.tar\.gz$/.test(name)).sort().reverse().slice(KEEP_BACKUPS)
  for (const name of old) rmSync(path.join(places.backups, name))
  return file
}

const snapshotOf = (places) => path.join(places.root, 'data-check.json')

const checkData = async (places, mode, version, data) => {
  const snapshot = snapshotOf(places)
  const answer = await run(process.execPath, [path.join(places.versions, version, 'scripts', 'data-check.mjs'), mode], { env: { ...process.env, DATA_CHECK_DIR: data, DATA_CHECK_SNAPSHOT: snapshot } })
  if (answer.code !== 0) throw new Refused(`The check of your data did not pass:\n${(answer.out || answer.err).trim().replace(/^DATA CHECK FAILED.*\n/, '').slice(0, 800)}`)
}

// The folder of the repository was chosen on the machine the data comes from. Here the app looks for it again.
const forgetRepoFolder = (data) => {
  const file = path.join(data, 'machines.json')
  if (!existsSync(file)) return
  const { builtInRepoFolder: folder, ...rest } = JSON.parse(readFileSync(file, 'utf8'))
  if (folder === undefined) return
  writeFileSync(`${file}.tmp`, JSON.stringify(rest), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

const aside = (places, word) => {
  if (listed(places.data).length === 0) return null
  const folder = path.join(places.root, `data-${word}-${stamp()}`)
  renameSync(places.data, folder)
  return folder
}

// The tunnel of a copy on a VM writes in the same folder on the Mac, so only an empty one goes.
const dropLogs = (places, names) => {
  for (const name of names) rmSync(path.join(places.logs, name), { force: true })
  if (existsSync(places.logs) && listed(places.logs).length === 0) rmdirSync(places.logs)
}

const dropProgram = async (places) => {
  await (await service(places)).drop()
  rmSync(places.current, { force: true })
  rmSync(places.versions, { recursive: true, force: true })
  dropLogs(places, ['app.log', 'app.log.old', 'install.log'])
}

const commands = {
  async look(places) {
    const disk = statfsSync(os.homedir())
    const { file } = await service(places)
    return { system: (await isMac()) ? 'macOS' : 'Linux', freeBytes: disk.bavail * disk.bsize, port: portIn(file), hasData: listed(places.data).length > 0 }
  },

  async freePort(places, { port }) {
    for (let next = port; next < port + PORTS_TO_TRY && next <= 65535; next += 1) if (!(await isTaken(next))) return { port: next }
    throw new Refused(`No free port found from ${port} on`)
  },

  // Everything until `start` happens in a folder of its own, so a stop in between changes nothing.
  async prepare(places, { id }) {
    makePrivate(places.root)
    makePrivate(places.logs)
    clearHalfDone(places)
    const folder = path.join(places.versions, `${id}.partial`)
    mkdirSync(folder, { recursive: true })
    return { folder }
  },

  async build(places, { id, version }, step) {
    const folder = path.join(places.versions, `${id}.partial`)
    const log = path.join(places.logs, 'install.log')
    rmSync(log, { force: true })
    const { searchPath } = await tools()
    const { NODE_ENV: _mode, ...rest } = process.env
    const env = { ...rest, PATH: searchPath }
    const npm = async (words, what) => {
      const answer = await run('npm', words, { cwd: folder, env, log })
      if (answer.code === 0) return
      const last = readFileSync(log, 'utf8').trim().split('\n').slice(-12).join('\n')
      rmSync(folder, { recursive: true, force: true })
      throw new Refused(`${what} did not work. The end of ${log}:\n\n${last}`)
    }
    await npm(['ci', '--include=dev', '--no-audit', '--no-fund'], 'Getting the parts of the app (npm ci)')
    step('installed')
    await npm(['run', 'build'], 'Building the app (npm run build)')
    rmSync(path.join(folder, 'data'), { recursive: true, force: true })
    symlinkSync(path.join('..', '..', 'data'), path.join(folder, 'data'))
    writeFileSync(path.join(folder, 'version.json'), JSON.stringify({ ...version, id }))
    renameSync(folder, path.join(places.versions, id))
    return {}
  },

  async busy(places, input) {
    await refuseWhileBusy(places, input)
    return {}
  },

  async start(places, { id, port, machineName, force }) {
    await refuseWhileBusy(places, { port, force })
    const app = await service(places)
    const before = currentVersion(places)
    const oldText = existsSync(app.file) ? readFileSync(app.file, 'utf8') : null
    await app.stop()
    try {
      await backUp(places)
      makePrivate(places.data)
      shortLog(path.join(places.logs, 'app.log'))
      switchTo(places, id)
      await app.put(app.text({ port, machineName, ...(await tools()) }))
      if (!(await waitForBuild(port, buildIdOf(places, id)))) throw new Refused(`The new version did not answer within ${PAGE_ANSWERS_WITHIN_MS / 1000} seconds. Its log: ${path.join(places.logs, 'app.log')}`)
    } catch (error) {
      if (before && oldText) {
        switchTo(places, before)
        await app.put(oldText)
        rmSync(path.join(places.versions, id), { recursive: true, force: true })
        throw new Refused(`${error.message}\nThe version from before runs again. Your data was not changed.`)
      }
      await app.drop()
      rmSync(places.current, { force: true })
      rmSync(path.join(places.versions, id), { recursive: true, force: true })
      throw new Refused(`${error.message}\nThe app was not installed. Run the same command again to try once more.`)
    }
    for (const old of versionsToDrop(listed(places.versions), [id, ...(before ? [before] : [])])) rmSync(path.join(places.versions, old), { recursive: true, force: true })
    return { build: buildIdOf(places, id), needsCommand: await app.afterStart() }
  },

  async status(places, { port }) {
    const id = currentVersion(places)
    const app = await service(places)
    return { version: about(places, id), running: await app.isRunning(), answers: await answersWith(port, buildIdOf(places, id ?? '')), build: buildIdOf(places, id ?? ''), data: places.data, hasData: listed(places.data).length > 0, log: path.join(places.logs, 'app.log') }
  },

  // ---------- move: the old side
  async pause(places, input) {
    await refuseWhileBusy(places, { ...input, everyRun: true })
    await (await service(places)).stop()
    try {
      makePrivate(places.data)
      await checkData(places, 'save', currentVersion(places), places.data)
      const snapshot = readFileSync(snapshotOf(places), 'utf8')
      rmSync(snapshotOf(places))
      return { snapshot }
    } catch (error) {
      await (await service(places)).start()
      throw error
    }
  },

  async resume(places, { port }) {
    await (await service(places)).start()
    return { answers: await waitForBuild(port, buildIdOf(places, currentVersion(places))) }
  },

  async retire(places) {
    await dropProgram(places)
    return { backup: aside(places, 'before-move') }
  },

  // ---------- move: the new side
  async receive(places, { id, snapshot }) {
    const incoming = path.join(places.root, 'incoming', 'data')
    writeFileSync(snapshotOf(places), snapshot, { mode: 0o600 })
    await checkData(places, 'compare', id, incoming)
    rmSync(snapshotOf(places))
    forgetRepoFolder(incoming)
    const kept = aside(places, 'from-before')
    rmSync(places.data, { recursive: true, force: true })
    renameSync(incoming, places.data)
    clearHalfDone(places)
    return { kept }
  },

  async undoReceive(places, { id, kept }) {
    await (await service(places)).drop()
    rmSync(places.current, { force: true })
    rmSync(path.join(places.versions, id), { recursive: true, force: true })
    clearHalfDone(places)
    if (kept !== undefined) rmSync(places.data, { recursive: true, force: true })
    if (kept) renameSync(kept, places.data)
    return {}
  },

  async remove(places, { data }) {
    await dropProgram(places)
    clearHalfDone(places)
    rmSync(snapshotOf(places), { force: true })
    if (data) rmSync(places.root, { recursive: true, force: true })
    return { data: places.data, hasData: listed(places.data).length > 0 }
  },

  // What a move left on the machine the copy came from. A copy that somebody runs there now keeps everything of its own.
  async dropMoved(places) {
    for (const name of listed(places.root).filter((one) => one.startsWith('data-before-move-'))) rmSync(path.join(places.root, name), { recursive: true, force: true })
    if (!existsSync(places.current) && listed(places.data).length === 0) rmSync(places.backups, { recursive: true, force: true })
    if (existsSync(places.root) && listed(places.root).length === 0) rmdirSync(places.root)
    return {}
  },

  async clean(places) {
    clearHalfDone(places)
    return {}
  },

  // ---------- the tunnel, always on the Mac you sit at
  async tunnel(places, { host, port }) {
    const { searchPath } = await tools()
    const ssh = findIn(searchPath, 'ssh')
    if (!ssh) throw new Refused('ssh is missing on this Mac')
    makePrivate(places.logs)
    const log = path.join(places.logs, 'tunnel.log')
    rmSync(log, { force: true })
    await putAgent(places.tunnelLabel, places.tunnelAgent, tunnelPlist({ places, ssh, host, port, searchPath }))
    return { log }
  },

  async waitForPage(places, { port, build }) {
    const answers = await waitForBuild(port, build)
    const log = path.join(places.logs, 'tunnel.log')
    return { answers, log, last: answers || !existsSync(log) ? '' : readFileSync(log, 'utf8').trim().split('\n').at(-1).slice(0, 300) }
  },

  async tunnelStatus(places, { port }) {
    return { running: /state = running/.test((await run('launchctl', ['print', `${domain()}/${places.tunnelLabel}`])).out), build: await answering(port) }
  },

  async dropTunnel(places) {
    await dropAgent(places.tunnelLabel, places.tunnelAgent)
    dropLogs(places, ['tunnel.log'])
    return {}
  },
}

const BREATH_MS = 1000

/** The answer goes out as lines that start with @@: one per finished step, then one with the result or the reason it failed. */
export const work = async (command, { name, ...input }) => {
  const say = (value) => process.stdout.write(`@@${JSON.stringify(value)}\n`)
  // A build must not go on after Ctrl+C or a lost connection: then writing fails. Every other step goes on to its end, so
  // nothing stays half done.
  const stop = () => {
    if (command !== 'build') return
    stopAll()
    process.exit(1)
  }
  process.stdout.on('error', stop)
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, stop)
  const breath = setInterval(() => process.stdout.write('\n'), BREATH_MS)
  try {
    say({ result: await commands[command](placesOf(name), input, (step) => say({ step })) })
  } catch (error) {
    say({ failed: error instanceof Refused ? error.message : `${command}: ${error.message}` })
  } finally {
    clearInterval(breath)
  }
}
