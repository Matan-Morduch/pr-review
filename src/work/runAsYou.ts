export interface RunAsYou {
  cwd: string
  command: string
  why: string
}

export interface CommandRun {
  cwd: string
  command: string
  status: 'running' | 'done' | 'failed'
  exitCode: number | null
  output: string
  at: string
}

const FOLDER = /^\/[A-Za-z0-9._/-]{0,400}$/
const MAX_COMMAND = 4000

export const parseRunAsYou = (value: unknown): RunAsYou | null => {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const cwd = typeof raw.cwd === 'string' ? raw.cwd.trim() : ''
  const command = typeof raw.command === 'string' ? raw.command.trim() : ''
  if (!FOLDER.test(cwd) || !command || command.length > MAX_COMMAND) return null
  return { cwd, command, why: typeof raw.why === 'string' ? raw.why.trim().slice(0, 300) : '' }
}

export const commandRunOf = (task: { report: { runAsYou?: RunAsYou } | null; commandRun?: CommandRun | null }): CommandRun | null => {
  const asked = task.report?.runAsYou
  const run = task.commandRun ?? null
  return asked && run && run.command === asked.command && run.cwd === asked.cwd ? run : null
}

export const RUN_AS_YOU_RULE =
  'When a command has to be run by Matan himself (a step the repo or its hooks leave to a human, such as accepting a lint rule or re-keying a baseline), put it in "runAsYou" with the absolute folder, the exact shell command and one line on what it changes, and end with status "waiting". The app shows it with a "Run it for me" button; after his click it runs in that folder on your machine as him and sends you the exit code and the output. Matan works only in the app: never ask him to use a terminal. Use it only for what you may not do yourself, keep it to the smallest command, never put secrets in it, and leave "runAsYou" out otherwise.'
