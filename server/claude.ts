import { type ChildProcess, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import path from 'node:path'
import { actingAs } from './actor.ts'
import { events } from './events.ts'
import { createDoubleCheck, type RunUsage, usageOf } from '../src/factory/runFacts.ts'
import { queuedView } from './runQueue.ts'
import { DATA_DIR } from './store.ts'
import { bump } from './topics.ts'
import { hostLabel, shellQuote, SSH_HOST, SSH_TARGET, sshArgs } from './vm.ts'
import { spawnSsh } from './sshGate.ts'
import { LOCAL_HOST } from '../src/lib/sshCommand.ts'
import { reconnectDelayMs } from '../src/lib/sshGate.ts'
import { STOPPED_BEFORE_START, STOPPED_BY_YOU } from '../src/factory/runText.ts'
import { pickAnswer, quietAfterAnswerMs, startsBackgroundWork } from '../src/lib/runAnswer.ts'
import { isPushableBranch, permissionMode, policyEnv, policyFlags, policyIsOn, policyOf, type RunPolicy, type Tier } from '../src/lib/runPolicy.ts'
import { type DeniedUse, watchDenied } from '../src/lib/runPolicyCheck.ts'
import { continueCommand, CUT_OFF_BY_RESTART, detachedStartCommand, KEEP_ALIVE_OPTIONS, reattachCommand, SSH_CONNECTION_FAILED, stopHereCommand } from './remoteRun.ts'

export interface RunEvent {
  seq: number
  t: 'text' | 'tool' | 'done' | 'error'
  text: string
}

export interface RunView {
  id: string
  kind: string
  status: 'running' | 'done' | 'error'
  startedAt: string
  finishedAt: string | null
  sessionId: string
  result: string | null
  events: RunEvent[]
  lastAt?: string
  tier?: Tier
  policy?: string
  cwd?: string
  // Where it runs. Missing for a run of an older version, and for one on the app server itself.
  host?: string
  denied?: DeniedUse[]
}

interface Run extends Omit<RunView, 'host'> {
  child: ChildProcess
  local: boolean
  host: string
  stopped: boolean
}

export interface RunRequest {
  kind: string
  prompt: string
  path: string
  sessionId: string
  resume: boolean
  local?: boolean
  host?: string
  forkFrom?: string
  withoutPrivacyPlugin?: true
  /** A stricter or wider policy than the kind alone gives. Only the server sets it. */
  policy?: string
  /** Another model than the usual one. Only the server sets it. */
  model?: string
  /** The playwright-e2e worktree of a feature E2E job, passed as ANCHOR_E2E_DIR. Only the server sets it. */
  e2eDir?: string
  /** The one branch a one-branch run's push tool may push to, passed as PR_REVIEW_PUSH_BRANCH. Only the server sets it. */
  pushBranch?: string
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const REMOTE_PATH = /^\/[A-Za-z0-9._/-]+$/
export const CLAUDE_MODEL = 'claude-opus-5-5'
const MODEL = /^claude-[a-z0-9.-]{1,60}$/
const SENDS_SLACK = new Set(['job:handover', 'job:ask', 'work:investigate', 'work:close', 'work:reply', 'hand-over-dm', 'release-post'])
// Claude's tools for claude.ai pages are off when it runs non-interactively, unless this is set.
const USES_PAGES = new Set(['work:design', 'work:check', 'work:ask', 'work:task-run', 'job:e2e-run', 'job:e2e-ship'])
const PRIVACY_PLUGIN_OFF = `--settings '{"enabledPlugins":{"cc-plugin-privacy@builtin":false}}' `

export const mergeQueueRun = (prompt: string, target: { cwd: string; sessionId: string }, host: string, policy: 'merge-judge' | 'merge-fix' | 'merge-checks'): RunRequest => ({
  kind: 'chat',
  prompt,
  path: target.cwd,
  sessionId: target.sessionId,
  resume: true,
  host,
  policy,
  withoutPrivacyPlugin: true,
})

const e2eDirPrefix = (dir: string | undefined) => (dir && REMOTE_PATH.test(dir) && !dir.includes('..') ? `env ANCHOR_E2E_DIR=${shellQuote(dir)} ` : '')

const pushBranchPrefix = (policy: RunPolicy | null, branch: string | undefined) => (policy?.git === 'branch' && isPushableBranch(branch) ? `env PR_REVIEW_PUSH_BRANCH=${shellQuote(branch)} ` : '')

export const claudeEnvPrefix = (kind: string) => (SENDS_SLACK.has(kind) ? 'env CLAUDE_SLACK_SKILL_GATE=off ' : USES_PAGES.has(kind) ? 'env CLAUDE_CODE_ARTIFACT=1 ' : '')
const MAX_EVENTS = 2000
const PROGRESS_LINE = /^\[(step|slice):/m
const KEEP_ALIVE_MS = 20_000

const KEPT_POLL_MS = 3000
const RUNS_DIR = path.join(DATA_DIR, 'runs')
const SSH_RETRY_WINDOW_MS = 15_000
const RECONNECT_FOR_MS = 2 * 60 * 60 * 1000
const START_WAIT_MS = 15 * 60 * 1000
const SSH_NEVER_CONNECTED = /Connection closed by UNKNOWN port|kex_exchange_identification|Connection refused|Connection timed out|Connection reset by peer|Could not resolve hostname|failed its last ssh logins/
const SERVER_STOPPED = 'The app server stopped while Claude was working, so the answer was not received. Run it again: Claude still knows what it already did.'

const runs = new Map<string, Run>()

interface KeptRun {
  key: string
  pid: number
  run: RunView
  detached?: boolean
  followUp?: unknown
  host?: string
}

export type OnFinish = (status: 'done' | 'error', result: string, run: RunView) => void

const keptFile = (key: string) => path.join(RUNS_DIR, `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`)

const keepRun = (key: string, run: RunView, detached: boolean, followUp: unknown, host: string) => {
  try {
    mkdirSync(RUNS_DIR, { recursive: true })
    const file = keptFile(key)
    const kept: KeptRun = { key, pid: process.pid, run, detached, followUp, host }
    writeFileSync(`${file}.tmp`, JSON.stringify(kept))
    renameSync(`${file}.tmp`, file)
  } catch (error) {
    console.error('[pr-review] could not keep the run', error)
  }
}

const isKeptRun = (value: unknown): value is KeptRun => {
  if (typeof value !== 'object' || value === null) return false
  const kept = value as Record<string, unknown>
  const run = kept.run as Record<string, unknown> | null | undefined
  return typeof kept.key === 'string' && typeof kept.pid === 'number' && typeof run === 'object' && run !== null && typeof run.id === 'string' && Array.isArray(run.events)
}

const keptRun = (key: string): RunView | null => {
  try {
    const kept: unknown = JSON.parse(readFileSync(keptFile(key), 'utf8'))
    if (!isKeptRun(kept) || kept.key !== key) return null
    if (kept.run.status !== 'running' || kept.pid === process.pid) return kept.run
    return { ...kept.run, status: 'error', finishedAt: kept.run.finishedAt ?? new Date().toISOString(), result: SERVER_STOPPED }
  } catch {
    return null
  }
}
const hostOf = (kept: KeptRun) => (typeof kept.host === 'string' && SSH_TARGET.test(kept.host) ? kept.host : SSH_HOST)

const keptHost = (key: string): string => {
  try {
    const kept: unknown = JSON.parse(readFileSync(keptFile(key), 'utf8'))
    return isKeptRun(kept) && kept.key === key ? hostOf(kept) : SSH_HOST
  } catch {
    return SSH_HOST
  }
}

const listeners = new Map<string, Set<ServerResponse>>()

const view = ({ child: _child, local, stopped: _stopped, host, ...rest }: Run): RunView => (local ? rest : { ...rest, host })

const broadcast = (key: string, payload: unknown) => {
  for (const response of listeners.get(key) ?? []) response.write(`data: ${JSON.stringify(payload)}\n\n`)
}

const toolSummary = (name: string, input: Record<string, unknown>) => {
  const detail = input.file_path ?? input.command ?? input.pattern ?? input.description ?? input.prompt ?? ''
  return `${name} ${String(detail).replace(/\s+/g, ' ').slice(0, 140)}`.trim()
}

export const isValidRunRequest = (value: unknown): value is RunRequest => {
  if (typeof value !== 'object' || value === null) return false
  const request = value as Record<string, unknown>
  return (
    typeof request.kind === 'string' &&
    typeof request.prompt === 'string' &&
    request.prompt.length > 0 &&
    typeof request.path === 'string' &&
    REMOTE_PATH.test(request.path) &&
    !request.path.includes('..') &&
    typeof request.sessionId === 'string' &&
    UUID.test(request.sessionId) &&
    typeof request.resume === 'boolean' &&
    (request.forkFrom === undefined || (typeof request.forkFrom === 'string' && UUID.test(request.forkFrom))) &&
    request.withoutPrivacyPlugin === undefined &&
    request.policy === undefined &&
    request.model === undefined &&
    request.e2eDir === undefined &&
    request.pushBranch === undefined
  )
}

/** Only what the page decides. Host, machine, fork and policy are the server's. */
export const fromBrowser = ({ kind, prompt, path, sessionId, resume }: Record<string, unknown>) => ({ kind, prompt, path, sessionId, resume })

export const runningKeys = (kind: string): string[] => [...runs].filter(([, run]) => run.status === 'running' && run.kind === kind).map(([key]) => key)

export const activeRuns = () => [...runs].filter(([, run]) => run.status === 'running').map(([key, run]) => ({ key, kind: run.kind, startedAt: run.startedAt, survivesRestart: !run.local, host: run.local ? null : run.host }))

export const currentRun = (key: string): RunView | null => {
  const run = runs.get(key)
  return run ? view(run) : keptRun(key)
}

const overSsh = (remoteCommand: string, host: string) => spawnSsh([...KEEP_ALIVE_OPTIONS, ...sshArgs(remoteCommand, host)], host, { stdio: ['pipe', 'pipe', 'pipe'] })

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export const resumeKeptRuns = (onFinishFor: (key: string, run: RunView, followUp: unknown) => OnFinish | undefined): string[] => {
  let names: string[] = []
  try {
    names = readdirSync(RUNS_DIR).filter((name) => name.endsWith('.json'))
  } catch {
    return []
  }
  const resumed: string[] = []
  for (const name of names) {
    try {
      const kept: unknown = JSON.parse(readFileSync(path.join(RUNS_DIR, name), 'utf8'))
      if (!isKeptRun(kept) || kept.detached !== true || kept.run.status !== 'running') continue
      if (kept.pid === process.pid || isAlive(kept.pid) || runs.has(kept.key)) continue
      drive(kept.key, { ...kept.run, events: [], result: null, finishedAt: null, denied: undefined }, null, kept.followUp, onFinishFor(kept.key, kept.run, kept.followUp), hostOf(kept))
      resumed.push(kept.key)
    } catch (error) {
      console.error('[pr-review] could not resume a kept run', name, error)
    }
  }
  return resumed
}

const isDouble = createDoubleCheck()

const whenRunEnds: ((key: string, run: RunView) => void)[] = []
export const onRunEnd = (listener: (key: string, run: RunView) => void) => void whenRunEnds.push(listener)

const whenRunStarts: ((host: string) => void)[] = []
export const onRunStart = (listener: (host: string) => void) => void whenRunStarts.push(listener)

// What each key was last asked, so Retry can ask the same again. Only until the app restarts.
const lastAsked = new Map<string, { request: RunRequest; onFinish?: OnFinish; followUp?: unknown }>()
export const askedLast = (key: string) => lastAsked.get(key) ?? null

export const startRun = (key: string, request: RunRequest, onFinish?: OnFinish, followUp?: unknown): RunView => {
  events.note({ type: 'run.started', text: `${request.kind} started`, data: { key, kind: request.kind, host: request.host ?? SSH_HOST } })
  if (!key.startsWith('job:')) lastAsked.set(key, { request, onFinish, followUp })
  if (isDouble(key, request.kind, request.prompt, Date.now())) events.note({ type: 'run.double', text: `${request.kind} started twice`, data: { key, kind: request.kind } })
  if (request.local !== true) whenRunStarts.forEach((listener) => listener(request.host ?? SSH_HOST))
  return drive(
    key,
    { ...policyView(request), id: randomUUID(), kind: request.kind, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, sessionId: request.sessionId, result: null, events: [] },
    request,
    followUp,
    onFinish,
  )
}

const policyView = (request: RunRequest): Pick<RunView, 'tier' | 'policy' | 'cwd'> =>
  policyIsOn(process.env.PR_REVIEW_RUN_POLICY) ? { tier: policyOf(request.policy ?? request.kind).tier, policy: request.policy ?? request.kind, cwd: request.path } : { cwd: request.path }

export const claudeLine = (request: RunRequest): string => {
  const sessionFile = `"$HOME"/.claude/projects/*/${request.sessionId}.jsonl`
  const fork = typeof request.forkFrom === 'string' && UUID.test(request.forkFrom) ? `--resume ${request.forkFrom} --fork-session --session-id` : '--session-id'
  const sessionFlag = `$(if ls ${sessionFile} >/dev/null 2>&1; then echo --resume; else echo ${fork}; fi)`
  const policy = policyIsOn(process.env.PR_REVIEW_RUN_POLICY) ? policyOf(request.policy ?? request.kind) : null
  const flags = policy ? policyFlags(policy) : ''
  return `${claudeEnvPrefix(request.kind)}${e2eDirPrefix(request.e2eDir)}${pushBranchPrefix(policy, request.pushBranch)}${policy ? policyEnv(policy) : ''}claude -p --permission-mode ${policy ? permissionMode(policy) : 'auto'} --output-format stream-json --verbose --model ${request.model && MODEL.test(request.model) ? request.model : CLAUDE_MODEL} ${request.withoutPrivacyPlugin ? PRIVACY_PLUGIN_OFF : ''}${sessionFlag} ${request.sessionId}${flags ? ` ${flags}` : ''}`
}

const drive = (key: string, started: RunView, request: RunRequest | null, followUp: unknown, onFinish?: OnFinish, keptOn: string = SSH_HOST): RunView => {
  if (request === null) {
    const host = keptOn
    const where = hostLabel(host)
    const local = false
    const runId = started.id
    const open = () => overSsh(reattachCommand(runId, 0), host)
    return follow({ key, started, where, host, local, runId, open, firstMode: 'reattach', prompt: null, followUp, onFinish })
  }
  const host = typeof request.host === 'string' && SSH_TARGET.test(request.host) ? request.host : SSH_HOST
  const claude = claudeLine(request)
  const command = `cd ${shellQuote(request.path)} && exec ${claude}`
  const local = request.local === true
  const runId = started.id
  const where = local ? 'the app server' : hostLabel(host)
  const localPath = `/opt/homebrew/bin:/usr/local/bin:${process.env.HOME ?? ''}/.local/bin:${process.env.PATH ?? ''}`
  const open = () =>
    local
      ? spawn('bash', ['-lc', command], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PATH: localPath } })
      : overSsh(detachedStartCommand(runId, request.path, claude), host)
  return follow({ key, started, where, host, local, runId, open, firstMode: 'start', prompt: request.prompt, followUp, onFinish })
}

interface Following {
  key: string
  started: RunView
  where: string
  host: string
  local: boolean
  runId: string
  open: () => ChildProcess
  firstMode: 'start' | 'reattach'
  prompt: string | null
  followUp: unknown
  onFinish?: OnFinish
}

const follow = ({ key, started, where, host, local, runId, open, firstMode, prompt, followUp, onFinish }: Following): RunView => {
  const child = open()
  const openedAt = Date.now()
  const run: Run = { ...started, child, local, host, stopped: false }
  const watch = run.policy && run.cwd ? watchDenied(policyOf(run.policy), run.cwd) : null
  const keep = () => {
    keepRun(key, view(run), !local, followUp, host)
    bump('runs')
  }
  runs.set(key, run)
  keep()
  broadcast(key, { type: 'start', run: view(run) })

  let usage: RunUsage = { cost: 0, context: null }
  const emit = (t: RunEvent['t'], text: string) => {
    const event: RunEvent = { seq: run.events.length, t, text }
    run.lastAt = new Date().toISOString()
    if (run.events.length < MAX_EVENTS || t === 'done' || t === 'error' || (t === 'text' && PROGRESS_LINE.test(text))) run.events.push(event)
    bump('activity')
    // A step Claude reached shows on the pages that list the job, not only in Activity.
    if (t === 'text' && PROGRESS_LINE.test(text)) bump('runs')
    broadcast(key, { type: 'event', runId: run.id, status: run.status, result: run.result, finishedAt: run.finishedAt, event })
  }
  const finish = (status: 'done' | 'error', text: string) => {
    if (run.status !== 'running') return
    const said = status === 'error' && run.stopped ? STOPPED_BY_YOU : text
    run.status = status
    run.finishedAt = new Date().toISOString()
    run.result = said
    emit(status, said)
    keep()
    events.note({
      type: 'run.finished',
      text: `${run.kind} ${status === 'done' ? 'finished' : 'failed'}`,
      data: { key, kind: run.kind, status, host, session: run.sessionId, ms: Date.parse(run.finishedAt) - Date.parse(run.startedAt), tools: run.events.filter((event) => event.t === 'tool').length, cost: usage.cost, added: usage.added ?? null, context: usage.context },
    })
    actingAs('app', () => onFinish?.(status, said, view(run)))
    actingAs('app', () => whenRunEnds.forEach((listener) => listener(key, view(run))))
  }
  const handleLine = (line: string) => {
    let message: Record<string, any>
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    usage = usageOf(usage, message)
    const denied = watch?.see(message)
    if (watch && denied) {
      run.denied = watch.uses
      if (message.type === 'assistant') console.warn(`[pr-review] ${key} (${run.kind}, ${run.tier}) used a tool its tier denies: ${denied.tool} ${denied.detail} (${denied.rule})`)
    }
    if (message.type === 'assistant') {
      for (const part of message.message?.content ?? []) {
        if (part.type === 'text' && part.text) emit('text', part.text)
        if (part.type === 'tool_use') {
          if (startsBackgroundWork(part.name, part.input ?? {})) usedBackground = true
          emit('tool', toolSummary(part.name, part.input ?? {}))
        }
      }
    }
    if (message.type === 'result') {
      const failed = message.is_error === true || message.subtype !== 'success'
      const text = String(message.result ?? message.subtype ?? '')
      if (failed) return finish('error', text)
      turns.push(text)
    }
  }

  const overNetwork = !local && host !== LOCAL_HOST
  const turns: string[] = []
  let usedBackground = false
  let quiet: ReturnType<typeof setTimeout> | undefined
  const settle = () => finish('done', pickAnswer(turns))
  const watchQuiet = () => {
    clearTimeout(quiet)
    if (turns.some((turn) => turn.trim())) quiet = setTimeout(settle, quietAfterAnswerMs(usedBackground))
  }

  let linesReceived = 0
  let lostAt: number | null = null
  let tries = 0
  let waitingToStart = false
  const reconnect = () => {
    if (run.status !== 'running') return
    run.child = overSsh(reattachCommand(runId, linesReceived), host)
    attach(run.child, 'reattach')
  }

  const attach = (child: ChildProcess, mode: 'start' | 'retry' | 'reattach') => {
  let buffer = ''
  let stderr = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    linesReceived += lines.length
    if (waitingToStart && lines.length > 0) {
      waitingToStart = false
      emit('text', `Connected to ${where}. Claude started.`)
    }
    if (lostAt !== null && lines.length > 0) {
      lostAt = null
      tries = 0
      emit('text', `Connected to ${where} again.`)
    }
    lines.filter((line) => line.trim()).forEach(handleLine)
    watchQuiet()
  })
  child.stderr?.on('data', (chunk: Buffer) => (stderr = (stderr + chunk.toString('utf8')).slice(-2000)))
  child.on('error', (error) => finish('error', `Could not start Claude on ${where}: ${error.message}`))
  child.on('close', (code) => {
    if (buffer.trim()) handleLine(buffer)
    clearTimeout(quiet)
    const neverConnected = overNetwork && mode !== 'reattach' && !run.stopped && run.status === 'running' && turns.length === 0 && linesReceived === 0 && SSH_NEVER_CONNECTED.test(stderr)
    if (neverConnected && Date.now() - openedAt < SSH_RETRY_WINDOW_MS && mode === 'start') {
      run.child = open()
      return attach(run.child, 'retry')
    }
    if (neverConnected && Date.now() - openedAt < START_WAIT_MS) {
      if (!waitingToStart) {
        waitingToStart = true
        emit('text', `No connection to ${where}, so Claude has not started yet. Trying again, less often each time, for ${START_WAIT_MS / 60_000} minutes; it starts by itself once the connection is back.`)
      }
      setTimeout(() => {
        if (run.status !== 'running') return
        if (run.stopped) return finish('error', STOPPED_BEFORE_START)
        run.child = open()
        attach(run.child, 'retry')
      }, reconnectDelayMs(tries++))
      return
    }
    if (!local && !run.stopped && run.status === 'running' && code === CUT_OFF_BY_RESTART) {
      lostAt = null
      emit('text', `${where} restarted while Claude was working. Claude goes on by itself and first checks what it already did.`)
      run.child = overSsh(continueCommand(runId, linesReceived), host)
      return attach(run.child, 'reattach')
    }
    const connectionLost = overNetwork && !run.stopped && run.status === 'running' && code === SSH_CONNECTION_FAILED && (mode === 'reattach' || linesReceived > 0 || !SSH_NEVER_CONNECTED.test(stderr))
    if (connectionLost && Date.now() - (lostAt ?? Date.now()) < RECONNECT_FOR_MS) {
      if (lostAt === null) {
        lostAt = Date.now()
        emit('text', `Lost the connection to ${where}. Claude keeps working there; the answer is picked up when the connection is back.`)
      }
      setTimeout(reconnect, reconnectDelayMs(tries++))
      return
    }
    if (connectionLost) return finish('error', `Lost the connection to ${where} for ${RECONNECT_FOR_MS / 3_600_000} hours, so the app stopped following this run. Claude may still have finished there; run the step again and Claude goes on where it was.`)
    if (turns.some((turn) => turn.trim()) || (turns.length > 0 && code === 0)) settle()
    finish('error', stderr.trim() || `Claude on ${where} exited with code ${code} before finishing.`)
  })
  child.stdin?.end(mode === 'reattach' ? '' : (prompt ?? ''))
  }
  attach(child, firstMode)
  return view(run)
}

export const stopRun = (key: string, options: { local?: boolean } = {}) => {
  const run = runs.get(key)
  const kept = run ? null : keptRun(key)
  const stopping = run?.status === 'running' ? run : kept?.status === 'running' ? kept : null
  if (!stopping) return
  const { id, sessionId } = stopping
  if (run) run.stopped = true
  run?.child.kill()
  if (options.local ?? run?.local) spawn('pkill', ['-f', sessionId], { stdio: 'ignore' })
  else {
    const host = run?.host ?? keptHost(key)
    spawnSsh(sshArgs(host === LOCAL_HOST ? stopHereCommand(id, sessionId) : `pkill -f ${shellQuote(sessionId)} || true`, host), host, { stdio: 'ignore' })
  }
}

export const broadcastQueued = (key: string) => broadcast(key, { type: 'queued', queued: queuedView(key) })

export const subscribe = (key: string, response: ServerResponse) => {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  response.write(`data: ${JSON.stringify({ type: 'snapshot', run: currentRun(key), queued: queuedView(key) })}\n\n`)
  const group = listeners.get(key) ?? new Set<ServerResponse>()
  group.add(response)
  listeners.set(key, group)
  const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), KEEP_ALIVE_MS)
  let lastKept = runs.has(key) ? null : (keptRun(key)?.status ?? null)
  const watchKept = setInterval(() => {
    if (runs.has(key) || lastKept !== 'running') return
    const kept = keptRun(key)
    if (!kept || kept.status === lastKept) return
    lastKept = kept.status
    response.write(`data: ${JSON.stringify({ type: 'snapshot', run: kept, queued: queuedView(key) })}\n\n`)
  }, KEPT_POLL_MS)
  response.on('close', () => {
    clearInterval(keepAlive)
    clearInterval(watchKept)
    group.delete(response)
  })
}
