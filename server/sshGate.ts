import { registerTimer } from './timers.ts'
import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn, type SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { createGate } from '../src/lib/sshGate.ts'

const gate = createGate()
const SSH_FAILED = 255
const CONNECTED_AFTER_MS = 25_000

const killGroup = (child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') => {
  if (child.pid === undefined) return
  try {
    process.kill(-child.pid, signal)
  } catch {
    child.kill(signal)
  }
}

class GatedSsh extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  real: ChildProcess | null = null
  cancelled = false
  exitCode: number | null = null
  get pid() {
    return this.real?.pid
  }
  kill(signal: NodeJS.Signals = 'SIGTERM') {
    if (this.real) killGroup(this.real, signal)
    else if (!this.cancelled) {
      this.cancelled = true
      setImmediate(() => this.emit('close', null, signal))
    }
    return true
  }
}

const refused = (host: string, retryAt: number | null): ChildProcessWithoutNullStreams => {
  const fake = new GatedSsh()
  fake.cancelled = true
  const wait = retryAt === null ? '' : ` Next try in ${Math.max(1, Math.round((retryAt - Date.now()) / 1000))}s.`
  setImmediate(() => {
    fake.stderr.end(`${host} failed its last ssh logins, so the app waits before trying again.${wait}\n`)
    fake.stdout.end()
    fake.emit('close', SSH_FAILED, null)
  })
  return fake as unknown as ChildProcessWithoutNullStreams
}

export const spawnSsh = (args: string[], host: string, options: SpawnOptions = {}): ChildProcessWithoutNullStreams => {
  const wrapper = new GatedSsh()
  const attempt = gate.request(host, Date.now(), () => {
    if (wrapper.cancelled) {
      setImmediate(() => attempt?.cancel())
      return
    }
    const real = spawn('ssh', args, { ...options, detached: true })
    wrapper.real = real
    let heard = false
    const timer = setTimeout(() => attempt?.connected(Date.now()), CONNECTED_AFTER_MS)
    const markHeard = () => {
      if (heard) return
      heard = true
      clearTimeout(timer)
      attempt?.connected(Date.now())
    }
    real.stdout?.on('data', markHeard)
    real.stdout?.pipe(wrapper.stdout)
    real.stderr?.pipe(wrapper.stderr)
    // An ssh that ends before it read everything breaks this pipe. Its exit code says what happened; unhandled, the error stops the whole app.
    real.stdin?.on('error', () => undefined)
    if (real.stdin) wrapper.stdin.pipe(real.stdin)
    real.on('error', (error) => {
      clearTimeout(timer)
      attempt?.failed(Date.now())
      wrapper.emit('error', error)
    })
    real.on('close', (code, signal) => {
      clearTimeout(timer)
      if (!heard) code === SSH_FAILED ? attempt?.failed(Date.now()) : attempt?.connected(Date.now())
      wrapper.exitCode = code
      wrapper.emit('exit', code, signal)
      wrapper.emit('close', code, signal)
    })
  })
  if (attempt === null) return refused(host, gate.state(host, Date.now()).retryAt)
  return wrapper as unknown as ChildProcessWithoutNullStreams
}

export const sshGateCounts = () => gate.counts()

const WATCH_MS = 60_000
const TOO_MANY = 15
registerTimer({
  name: 'ssh-watch',
  label: 'Machine logins',
  everyMs: WATCH_MS,
  safety: 'harmless',
  run: () => {
    const counts = gate.counts()
    const total = Object.values(counts).reduce((sum, entry) => sum + entry.connecting + entry.waiting, 0)
    if (total > TOO_MANY) console.error(`[pr-review] ${total} ssh logins open or waiting: ${JSON.stringify(counts)}`)
  },
})

export const sshGateState = (host: string) => gate.state(host, Date.now())
