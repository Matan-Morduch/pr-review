import { lastedFor } from './activityView'

export type SessionState = 'running' | 'idle' | 'unknown'

// One Claude process as the machine reports it (`LOAD_SCRIPT` in `server/vm.ts`). Never its command line: that holds prompts.
export interface ClaudeProcess {
  pid: number
  sessionId: string | null
  cwd: string | null
  branch: string | null
  state: SessionState
  upSeconds: number | null
  lastAt: string | null
  cpu: number | null
  // The name given with /rename; only this, never the transcript, leaves the machine.
  name?: string | null
}

// A session the app started or picked, and the page it belongs to. A folder starting with `~/` is read from the home folder of any machine.
export interface KnownSession {
  what: string
  title: string
  ticket: string | null
  href: string
  ids: readonly string[]
  folders: readonly string[]
  machine: string | null
}

export interface AppSession {
  what: string
  title: string
  ticket: string | null
  href: string
}

export interface SessionRow {
  pid: number
  sessionId: string | null
  folder: string | null
  branch: string | null
  state: SessionState
  upSeconds: number | null
  lastAt: string | null
  cpu: number | null
  name?: string | null
  app: AppSession | null
  // The id of its sheet, when it runs where the app can read it and write to it.
  sheet?: string
}

const appOf = ({ what, title, ticket, href }: KnownSession): AppSession => ({ what, title, ticket, href })

const holds = (folder: string, cwd: string): number => {
  if (folder.startsWith('~/')) {
    const tail = folder.slice(1)
    return cwd.endsWith(tail) || cwd.includes(`${tail}/`) ? tail.length : -1
  }
  return cwd === folder || cwd.startsWith(`${folder}/`) ? folder.length : -1
}

const byFolder = (cwd: string, known: readonly KnownSession[], machine: string): KnownSession | null => {
  let best: { record: KnownSession; depth: number } | null = null
  for (const record of known) {
    if (record.machine !== null && record.machine !== machine) continue
    for (const folder of record.folders) {
      const depth = holds(folder, cwd)
      if (depth > (best?.depth ?? -1)) best = { record, depth }
    }
  }
  return best?.record ?? null
}

const PR_CHECKOUT = /\/pr-review-worktrees\/([\w.-]+)-(\d+)(?:\/|$)/
const BUILD_SESSION = /\/pr-review-work\/sessions\/(([a-z][a-z0-9]*-\d+)[\w.-]*)(?:\/|$)/
const WORK_FOLDER = /\/pr-review-work\/(w-[a-z0-9]{6,20})(?:\/|$)/

// The folders the app makes on a machine say what they are for, also when no record names the session.
const byPlace = (cwd: string, repos: readonly string[]): AppSession | null => {
  const checkout = PR_CHECKOUT.exec(cwd)
  const repo = checkout && repos.find((name) => name.split('/')[1] === checkout[1])
  if (checkout && repo) return { what: 'Claude on the pull request', title: `#${checkout[2]}`, ticket: null, href: `?pr=${encodeURIComponent(`${repo}#${checkout[2]}`)}` }
  const build = BUILD_SESSION.exec(cwd)
  if (build) return { what: 'Claude builds', title: build[1], ticket: build[2].toUpperCase(), href: `?project=${build[2].toUpperCase()}` }
  const work = WORK_FOLDER.exec(cwd)
  if (work) return { what: 'Claude at work', title: work[1], ticket: null, href: `?work=${work[1]}` }
  return null
}

const STATE_ORDER: Record<SessionState, number> = { running: 0, unknown: 1, idle: 2 }

const order = (left: SessionRow, right: SessionRow) =>
  Number(left.app === null) - Number(right.app === null) || STATE_ORDER[left.state] - STATE_ORDER[right.state] || (right.lastAt ?? '').localeCompare(left.lastAt ?? '') || (left.upSeconds ?? Infinity) - (right.upSeconds ?? Infinity)

export const matchSessions = (live: readonly ClaudeProcess[], known: readonly KnownSession[], machine: string, repos: readonly string[]): SessionRow[] =>
  live
    .map((process): SessionRow => {
      const named = process.sessionId ? known.find((record) => record.ids.includes(process.sessionId as string)) : undefined
      const placed = !named && process.cwd ? byFolder(process.cwd, known, machine) : null
      const record = named ?? placed
      const app = record ? appOf(record) : process.cwd ? byPlace(process.cwd, repos) : null
      return { pid: process.pid, sessionId: process.sessionId, folder: process.cwd, branch: process.branch, state: process.state, upSeconds: process.upSeconds, lastAt: process.lastAt, cpu: process.cpu, name: process.name ?? null, app }
    })
    .sort(order)

const DAY_SECONDS = 86_400

const ageText = (seconds: number) => {
  if (seconds < DAY_SECONDS) return lastedFor(seconds * 1000)
  const days = Math.floor(seconds / DAY_SECONDS)
  return `${days} day${days === 1 ? '' : 's'}`
}

const HOME = /^\/(?:home|Users)\/[^/]+(?=\/|$)/
const shortFolder = (folder: string) => folder.replace(HOME, '~')

const stateText = (row: SessionRow, now: number) => {
  if (row.state === 'running') return 'Running'
  if (row.state !== 'idle') return null
  return row.lastAt ? `Idle for ${ageText(Math.max(0, (now - Date.parse(row.lastAt)) / 1000))}` : 'Idle'
}

export interface SessionLine {
  title: string
  // The /rename name of an app session, shown beside its title.
  name: string | null
  outside: boolean
  detail: string
  href: string | null
  // What the app needs to go on with it here; null when it has a page or a sheet, or when its folder or id is not known.
  own: { session: string; folder: string } | null
}

export const sessionLine = (row: SessionRow, now: number, nameOf: (ticket: string) => string = () => ''): SessionLine => {
  const project = row.app?.ticket ? nameOf(row.app.ticket) || row.app.ticket : null
  const about = row.app && [project && !row.app.title.includes(project) ? project : null, row.app.title].filter(Boolean).join(' › ')
  const title = row.app ? (about ? `${row.app.what}: ${about}` : row.app.what) : row.name || 'Not started by this app'
  const detail = [
    stateText(row, now),
    row.upSeconds !== null && `open for ${ageText(row.upSeconds)}`,
    row.cpu !== null && row.cpu >= 1 && `CPU ${Math.round(row.cpu)}%`,
    row.sessionId && row.sessionId.slice(0, 8),
    row.folder ? shortFolder(row.folder) : 'folder unknown',
    row.branch,
  ]
    .filter(Boolean)
    .join(' · ')
  return { title, name: row.app ? (row.name ?? null) : null, outside: row.app === null, detail, href: row.app?.href ?? null, own: !row.app && !row.sheet && row.sessionId && row.folder ? { session: row.sessionId, folder: row.folder } : null }
}

export const sessionsSummary = (rows: readonly SessionRow[]): string => {
  const mine = rows.filter((row) => row.app !== null).length
  const total = `${rows.length} Claude conversation${rows.length === 1 ? '' : 's'}`
  if (mine === 0) return `${total}, none from the app`
  return mine === rows.length && rows.length === 1 ? `${total}, from the app` : `${total}, ${mine} from the app`
}

// The sheet of each row: only where one conversation, and no other, is in that folder on both sides.
export const withSheets = (rows: readonly SessionRow[], machine: string, terminals: readonly { machine: string; name: string; folder: string | null }[]): SessionRow[] =>
  rows.map((row) => {
    const here = terminals.filter((terminal) => terminal.machine === machine && terminal.folder !== null && terminal.folder === row.folder)
    return here.length === 1 && rows.filter((other) => other.folder === row.folder).length === 1 ? { ...row, sheet: `herdr:${machine}:${here[0].name}` } : row
  })
