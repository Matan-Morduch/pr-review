// Runs commands on the machine where the app runs: here, or over ssh.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Problem } from './options.mjs'

const HERE = import.meta.dirname
const SSH_FAILED = 255
const quote = (text) => `'${text.replace(/'/g, `'\\''`)}'`


export const sshCommand = (host, command, options = []) => ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15', ...options, host, `bash -lc ${quote(command)}`]]

const running = new Set()
/** Children have a process group of their own, so Ctrl+C reaches only this program, which decides what stops. */
const start = (file, args, stdio, options = {}) => {
  const child = spawn(file, args, { stdio, detached: true, ...options })
  running.add(child)
  child.on('close', () => running.delete(child))
  child.stdin?.on('error', () => undefined)
  return child
}

export const stopRunning = () => {
  for (const child of running) {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
  }
}

const ended = (child) =>
  new Promise((resolve) => {
    child.on('error', (error) => resolve({ code: 127, problem: error.message }))
    child.on('close', (code) => resolve({ code: code ?? 1 }))
  })

// One login for the whole installation: a VM behind gcloud needs some seconds for each. When it cannot be opened, the
// command itself tries, and its error says why.
let folder = null
const opened = new Map()
const sharedPath = () => `ControlPath=${(folder ??= mkdtempSync('/tmp/software-factory-'))}/%C`
const openShared = (host) => {
  if (!opened.has(host)) opened.set(host, ended(start('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15', '-o', sharedPath(), '-o', 'ControlPersist=600', '-MNf', host], 'ignore')))
  return opened.get(host)
}

export const hangUp = async () => {
  for (const host of opened.keys()) await ended(start('ssh', ['-o', sharedPath(), '-O', 'exit', host], 'ignore'))
  opened.clear()
  if (folder) rmSync(folder, { recursive: true, force: true })
  folder = null
}

const programFor = async (host, command) => {
  if (host === null) return ['bash', ['-c', command]]
  await openShared(host)
  return sshCommand(host, command, ['-o', 'ControlMaster=no', '-o', sharedPath()])
}

const lastLine = (text) => text.trim().split('\n').at(-1) ?? ''

export const unreachable = (host, text) => {
  const said = lastLine(text)
  if (/host key verification failed/i.test(text)) return `${host} is new to this Mac, so ssh wants to ask you something first.\n  Run this once, then the same command again:\n    ssh ${host}`
  if (/permission denied/i.test(text)) return `${host} did not let you in without a password: ${said}\n  The app needs an ssh key. This must work without a question:\n    ssh -o BatchMode=yes ${host} true`
  if (/could not resolve/i.test(text)) return `ssh does not know ${host}.\n  Type the name you use in: ssh <name>`
  return `${host} does not answer: ${said || 'the connection closed'}\n  Check that this works:\n    ssh ${host}`
}

/** Runs one command. `out` holds everything it said. */
export const run = async (host, command, { input = '', onOutput } = {}) => {
  const child = start(...(await programFor(host, command)), 'pipe')
  let out = ''
  let err = ''
  child.stdout.on('data', (chunk) => ((out += chunk), onOutput?.(String(chunk))))
  child.stderr.on('data', (chunk) => (err += chunk))
  child.stdin.end(input)
  const { code, problem } = await ended(child)
  if (host !== null && code === SSH_FAILED && !out.includes('@@')) throw new Problem(unreachable(host, err))
  return { code, out, err: problem ?? err }
}

const answersIn = (text) => text.split('\n').filter((line) => line.startsWith('@@')).map((line) => JSON.parse(line.slice(2)))

/** Runs one command of worker.mjs there. */
export const work = async (host, command, input = {}, onStep = () => undefined) => {
  const source = readFileSync(path.join(HERE, 'worker.mjs'), 'utf8')
  let rest = ''
  const onOutput = (text) => {
    const lines = (rest + text).split('\n')
    rest = lines.pop()
    for (const { step } of answersIn(lines.join('\n'))) if (step) onStep(step)
  }
  const { out, err } = await run(host, 'node --input-type=module -', { input: `${source}\nawait work(${JSON.stringify(command)}, ${JSON.stringify(input)})\n`, onOutput })
  const answer = answersIn(out).at(-1)
  if (answer?.failed) throw new Problem(answer.failed)
  if (!answer?.result) throw new Problem(`${host ?? 'This computer'} stopped answering in the middle (${command}). ${lastLine(err)}`.trim())
  return answer.result
}

/** Asks check.sh there what is missing. */
export const checkTools = async (host) => {
  const { code, out, err } = await run(host, `bash -s -- all ${quote(host ?? 'this computer')} ${host === null ? '' : quote(host)}`, { input: readFileSync(path.join(HERE, 'check.sh'), 'utf8') })
  if (code !== 0) throw new Problem((out || err).trim())
}

const flow = async (from, to) => {
  const [sent, received] = [ended(from), ended(to)]
  let problem = ''
  from.stderr.on('data', (chunk) => (problem += chunk))
  to.stderr.on('data', (chunk) => (problem += chunk))
  await pipeline(from.stdout, to.stdin).catch(() => undefined)
  const codes = [(await sent).code, (await received).code]
  if (codes.some((code) => code !== 0)) throw new Problem(`Copying did not work: ${lastLine(problem) || 'the connection closed'}`)
}

// macOS puts files of its own into an archive, which Linux would unpack beside the real ones.
const PLAIN_TAR = { ...process.env, COPYFILE_DISABLE: '1' }

/** Copies the files git knows in this clone, as they are now. */
export const copyClone = async (clone, host, folder) => {
  const list = await ended(start('git', ['-C', clone, 'rev-parse', '--git-dir'], 'ignore'))
  if (list.code !== 0) throw new Problem(`${clone} is not a git clone. Get one with: gh repo clone Matan-Morduch/pr-review software-factory`)
  const files = start('git', ['-C', clone, 'ls-files', '-z'], ['ignore', 'pipe', 'inherit'])
  let names = ''
  files.stdout.on('data', (chunk) => (names += chunk))
  await ended(files)
  const present = names.split('\0').filter((name) => name && existsSync(path.join(clone, name)))
  const unpack = await programFor(host, `tar -xzf - -C ${quote(folder)}`)
  const from = start('tar', ['--no-xattrs', '-czf', '-', '--null', '-T', '-'], 'pipe', { cwd: clone, env: PLAIN_TAR })
  from.stdin.end(present.join('\0'))
  await flow(from, start(...unpack, ['pipe', 'ignore', 'pipe']))
}

/** Copies the data folder of one copy into `incoming` of another. It passes through this program and is written nowhere else. */
export const copyData = async (fromHost, toHost, folder) => {
  const pack = await programFor(fromHost, `COPYFILE_DISABLE=1 tar --no-xattrs -czf - -C "$HOME/${folder}" data`)
  const unpack = await programFor(toHost, `umask 077; mkdir -p "$HOME/${folder}/incoming" && tar -xzf - -C "$HOME/${folder}/incoming"`)
  await flow(start(...pack, ['ignore', 'pipe', 'pipe']), start(...unpack, ['pipe', 'ignore', 'pipe']))
}
