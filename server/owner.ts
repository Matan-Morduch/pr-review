import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { changeConfig, readConfig } from './config.ts'
import { registerTimer } from './timers.ts'
import { cleanOwner, type Owner, setOwner } from '../src/lib/owner.ts'

const run = promisify(execFile)
const ASK_MS = 15_000
const LOOK_MS = 60_000

const askGithub = async (): Promise<unknown> => JSON.parse((await run('gh', ['api', 'user'], { timeout: ASK_MS })).stdout)

export const ownerFromGithub = (user: unknown): Owner => {
  const { name, login } = typeof user === 'object' && user !== null ? (user as Record<string, unknown>) : {}
  const { fullName, login: signedIn } = cleanOwner({ fullName: name, login })
  return cleanOwner({ name: fullName?.split(' ')[0], fullName, login: signedIn })
}

const look = async (ask: () => Promise<unknown>): Promise<Owner> => {
  const kept = cleanOwner((await readConfig()).owner)
  setOwner(kept)
  if (kept.login) return kept
  // Nobody signed in to gh yet: the texts say "the owner" until the next look.
  const found = ownerFromGithub(await ask().catch(() => null))
  if (!found.login) return kept
  await changeConfig((config) => ({ ...config, owner: { ...found, ...cleanOwner(config.owner) } }))
  const owner = cleanOwner((await readConfig()).owner)
  setOwner(owner)
  return owner
}

let looking: Promise<Owner> | null = null

export const loadOwner = (ask: () => Promise<unknown> = askGithub): Promise<Owner> => (looking ??= look(ask).finally(() => (looking = null)))

// Before the first timer runs, so a run that starts by itself after a restart has the name.
export const startOwner = (): void => void loadOwner().catch((error: unknown) => console.error('[pr-review] the name of the owner could not be read', error))

registerTimer({ name: 'owner', label: 'Read the name of the owner of this copy', everyMs: LOOK_MS, safety: 'harmless', run: () => loadOwner() })
