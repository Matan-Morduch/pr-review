import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'
import { LOCAL_HOST } from '../src/lib/sshCommand.ts'

/** Whether a host is this machine, reached without ssh. In the sandbox its stand-in for ssh runs everything, this machine too. */
export const runsHere = (host: string): boolean => host === LOCAL_HOST && !process.env.PR_REVIEW_SANDBOX

// What npm, vite and the app set for the app itself. Over ssh none of it reaches a command, and NODE_ENV=production would make yarn install leave packages out.
const OF_THE_APP = /^(NODE_ENV|INIT_CWD|PR_REVIEW_.*|npm_.*|VITE.*|CLAUDECODE|CLAUDE_CODE_.*)$/
const NPM_PATH = /node_modules\/(\.bin|.*node-gyp-bin)$/

export const localEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !OF_THE_APP.test(name)))
  const folders = (env.PATH ?? '').split(path.delimiter).filter((folder) => !NPM_PATH.test(folder))
  return { ...kept, PATH: folders.join(path.delimiter) }
}

const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

// A login shell puts the folders of the system first (macOS) or drops the others (Debian); the PATH of the app was set up for this person, so it goes first again.
export const localCommand = (command: string, searchPath: string): string => `export PATH=${quote(searchPath)}:"$PATH"\n${command}`

/** Starts a command on this machine in a process group of its own, so a restart of the app leaves it alone and a stop reaches everything it started. */
export const spawnHere = (command: string, options: SpawnOptions): ChildProcess => {
  const env = localEnv(process.env)
  return spawn('bash', ['-lc', localCommand(command, env.PATH ?? '')], { ...options, env, cwd: homedir(), detached: true })
}
