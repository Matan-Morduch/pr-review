import { AS_YOU } from '../lib/runPolicy'
import { deniedBy } from '../lib/runPolicyCheck'
import { ownerName } from '../lib/owner'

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

/** Why the app may not run this command for the owner, or null when it may. */
export const keptForOwner = (command: string): string | null =>
  deniedBy(AS_YOU, 'Bash', { command }, '/') ? 'The rules of the repository leave this command to you (a baseline update, a merge, marking a pull request ready, a push to master or a force push), so the app does not run it.' : null

export const commandRunOf = (task: { report: { runAsYou?: RunAsYou } | null; commandRun?: CommandRun | null }): CommandRun | null => {
  const asked = task.report?.runAsYou
  const run = task.commandRun ?? null
  return asked && run && run.command === asked.command && run.cwd === asked.cwd ? run : null
}

export const RUN_AS_YOU_RULE = () =>
  `When a command has to be run by ${ownerName()} (a step the repo or its hooks leave to a human, such as accepting a lint rule), put it in "runAsYou" with the absolute folder, the exact shell command and one line on what it changes, and end with status "waiting". The app shows it with a "Run it for me" button; after the click it runs in that folder on your machine as ${ownerName()} and sends you the exit code and the output. ${ownerName()} works only in the app: never ask ${ownerName()} to use a terminal. Use it only for what you may not do yourself, keep it to the smallest command, never put secrets in it, never use it for \`yarn update-baseline\`, a merge, marking a pull request ready, a push to master or a force push (the app refuses those: say in "waitingFor" what is needed and why instead), and leave "runAsYou" out otherwise.`
