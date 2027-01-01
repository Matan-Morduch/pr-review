import { APP_ITSELF, NOT_STARTED, pastedCode, problemIn, SIGN_INS, type SignInKind, type SignInView, waitingIn } from '../src/lib/signIn.ts'
import { LOCAL_HOST } from '../src/lib/sshCommand.ts'
import { allMachines } from './machines.ts'
import { forgiveSshFailures, spawnSsh } from './sshGate.ts'
import { forgetGithubToken, githubToken, HttpError } from './store.ts'
import { bump } from './topics.ts'
import { sshArgs } from './vm.ts'

const GIVE_UP_MS = 15 * 60_000
const MAX_OUTPUT = 64_000

// Fixed commands: a request names only the kind and the machine. The second half lets git use the new login, unless git has one of its own.
const GITHUB = `gh auth login --web --hostname github.com --scopes workflow && { git config --get-regexp '^credential\\..*helper$' >/dev/null 2>&1 || gh auth setup-git --hostname github.com || true; }`
// Whoever has a login script of their own gets in with that one, not with an account of Google.
const GOOGLE = 'if [ -x "$HOME/.local/bin/vm-login" ]; then "$HOME/.local/bin/vm-login" </dev/null; else gcloud auth login --no-launch-browser; fi'
// Claude Code goes on waiting when nobody can answer it any more, so the shell around it ends it: when it is stopped itself, and after 15 minutes.
// BROWSER keeps it from opening a browser over there. The last look is for a Mac that does not let it save the login.
const CLAUDE = `exec 3<&0
BROWSER=/usr/bin/true claude auth login --claudeai <&3 &
login=$!
trap 'kill $login 2>/dev/null' EXIT HUP INT TERM
for _ in $(seq 900); do kill -0 $login 2>/dev/null || break; sleep 1; done
kill $login 2>/dev/null
wait $login && claude auth status 2>/dev/null | grep -q '"loggedIn": *true'`
const COMMANDS: Record<SignInKind, string> = { github: GITHUB, gcloud: GOOGLE, claude: CLAUDE }

interface Running {
  view: SignInView
  child: ReturnType<typeof spawnSsh>
  timer: ReturnType<typeof setTimeout>
}

// In memory only: a link, a code and what the program said are never written to a file, a log or an event.
const signIns = new Map<string, Running>()
const isAlive = ({ view }: Running) => view.state === 'starting' || view.state === 'waiting' || view.state === 'checking'

interface Place {
  key: string
  host: string
  kind: SignInKind
}

const placeOf = async (machine: unknown, kind: unknown): Promise<Place> => {
  const known = SIGN_INS.find((one) => one === kind)
  if (!known) throw new HttpError(400, 'Unknown sign-in')
  if (known === 'gcloud' && machine !== APP_ITSELF) throw new HttpError(400, 'Only the computer the app runs on signs in to Google')
  if (machine === APP_ITSELF) return { key: `${APP_ITSELF}|${known}`, host: LOCAL_HOST, kind: known }
  const found = (await allMachines()).find((one) => one.id === machine)
  if (!found) throw new HttpError(404, 'This machine is not in Settings › Connections')
  return { key: `${found.id}|${known}`, host: found.host, kind: known }
}

const start = ({ key, host, kind }: Place): SignInView => {
  const before = signIns.get(key)
  if (before && isAlive(before)) return before.view
  const child = spawnSsh(sshArgs(COMMANDS[kind], host), host, { stdio: ['pipe', 'pipe', 'pipe'] })
  const mine: Running = { view: { ...NOT_STARTED, state: 'starting' }, child, timer: setTimeout(() => child.kill(), GIVE_UP_MS) }
  signIns.set(key, mine)
  let output = ''
  const show = (view: SignInView) => {
    mine.view = view
    bump('sign-in')
  }
  const hear = (chunk: Buffer) => {
    output = (output + chunk.toString('utf8')).slice(-MAX_OUTPUT)
    const waiting = mine.view.state === 'starting' ? waitingIn(kind, output) : null
    if (waiting) show({ ...waiting, state: 'waiting', problem: null })
  }
  child.stdout.on('data', hear)
  child.stderr.on('data', hear)
  const end = (code: number | null) => {
    if (!isAlive(mine)) return
    clearTimeout(mine.timer)
    const problem = code === 0 ? null : problemIn(kind, output)
    output = ''
    if (code === 0 && kind === 'github' && host === LOCAL_HOST) forgetGithubToken()
    if (code === 0 && kind === 'gcloud') forgiveSshFailures()
    show({ ...NOT_STARTED, state: code === 0 ? 'done' : 'failed', problem })
  }
  child.on('error', () => end(null))
  child.on('close', end)
  bump('sign-in')
  return mine.view
}

const paste = ({ key, kind }: Place, value: unknown): SignInView => {
  const mine = signIns.get(key)
  if (mine?.view.state !== 'waiting' || !mine.view.takesCode) throw new HttpError(409, 'This sign-in does not wait for a code any more. Start again.')
  const code = pastedCode(kind, value)
  if (!code) throw new HttpError(400, 'Paste the whole code the page shows')
  mine.view = { ...NOT_STARTED, state: 'checking' }
  mine.child.stdin.end(`${code}\n`)
  bump('sign-in')
  return mine.view
}

const stop = ({ key }: Place): SignInView => {
  const mine = signIns.get(key)
  if (mine) {
    clearTimeout(mine.timer)
    signIns.delete(key)
    if (isAlive(mine)) mine.child.kill()
    mine.view = NOT_STARTED
    bump('sign-in')
  }
  return NOT_STARTED
}

export const signInRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (method === 'GET' && url.pathname === '/sign-in') {
    const { key } = await placeOf(url.searchParams.get('machine'), url.searchParams.get('kind'))
    return signIns.get(key)?.view ?? NOT_STARTED
  }
  if (method === 'GET' && url.pathname === '/sign-in/github') return { signedIn: await githubToken().then(() => true, () => false) }
  if (method !== 'POST') throw new HttpError(404, 'Unknown sign-in route')
  const { machine, kind, code } = await body()
  if (url.pathname === '/sign-in') return start(await placeOf(machine, kind))
  if (url.pathname === '/sign-in/code') return paste(await placeOf(machine, kind), code)
  if (url.pathname === '/sign-in/stop') return stop(await placeOf(machine, kind))
  throw new HttpError(404, 'Unknown sign-in route')
}
