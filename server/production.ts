import { mkdir, readFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isFlagKey, type KeyFacts, keyFrom, type ProductionFlag, withOpened } from '../src/factory/release.ts'
import { HttpError, writeJson } from './store.ts'

// The one place that reaches production. Its host is fixed here; no setting, request or environment name may change it.
const API = 'https://boapi.app.sayanchor.com'
const TIMEOUT_MS = 20_000
const OWNER_ONLY = 0o600

// Not in the data folder, so no backup, sandbox or data check ever copies it. Read when it is used, never sent to a page, a log or a Claude run.
const file = () => path.join(homedir(), '.pr-review', 'production-backoffice.json')

const RENEW = 'Save a new one in Settings › Connections'

const saved = async (): Promise<KeyFacts | null> => {
  try {
    return keyFrom((JSON.parse(await readFile(file(), 'utf8')) as { token?: unknown }).token)
  } catch {
    return null
  }
}

export interface ProductionKeyView {
  saved: boolean
  email: string | null
  until: string | null
  expired: boolean
}

const isOver = (key: KeyFacts) => key.until !== null && Date.parse(key.until) <= Date.now()

export const productionKey = async (): Promise<ProductionKeyView> => {
  const key = await saved()
  return { saved: key !== null, email: key?.email ?? null, until: key?.until ?? null, expired: key !== null && isOver(key) }
}

const ask = async (key: KeyFacts, where: string, body?: unknown): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(`${API}${where}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: `BoAuthToken=${key.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new Error('Production Backoffice did not answer')
  }
  if (response.status === 401 || response.status === 403) throw new Error(`Production Backoffice refused the key: it ended, or its owner is not an admin. ${RENEW}`)
  return response
}

const requireProductionKey = async (): Promise<KeyFacts> => {
  const key = await saved()
  if (!key) throw new Error('No production key is saved. Add it in Settings › Connections')
  if (isOver(key)) throw new Error(`The production key ended. ${RENEW}`)
  return key
}

export const saveProductionKey = async (body: Record<string, unknown>): Promise<ProductionKeyView> => {
  if (body.key === '') {
    await rm(file(), { force: true })
    return productionKey()
  }
  const key = keyFrom(body.key)
  if (!key) throw new HttpError(400, 'This is not a Backoffice key. Copy the value of the BoAuthToken cookie')
  if (isOver(key)) throw new HttpError(400, 'This key ended already. Sign in to production Backoffice again and copy the new one')
  let status: number
  try {
    status = (await ask(key, '/v2/feature-flags/')).status
  } catch (error) {
    throw new HttpError(400, `Key not saved: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (status !== 200) throw new HttpError(400, `Key not saved: production Backoffice answered ${status}`)
  await mkdir(path.dirname(file()), { recursive: true, mode: 0o700 })
  await writeJson(file(), { token: key.token }, OWNER_ONLY)
  return productionKey()
}

const readWith = async (key: KeyFacts): Promise<ProductionFlag[]> => {
  const response = await ask(key, '/v2/feature-flags/')
  if (!response.ok) throw new Error(`Production Backoffice answered ${response.status}`)
  const { featureFlags } = (await response.json()) as { featureFlags?: ProductionFlag[] }
  return Array.isArray(featureFlags) ? featureFlags : []
}

const flagIn = (flags: readonly ProductionFlag[], name: string) => flags.find((flag) => flag.key === name && flag.status !== 'deleted') ?? null

export interface FlagState {
  key: string
  state: 'open' | 'closed' | 'missing' | 'unknown'
  // Businesses it stays closed for, also after it opens.
  closedFor: number
  openFor: number
}

const stateOf = (name: string, flag: ProductionFlag | null): FlagState => ({
  key: name,
  state: flag === null ? 'missing' : flag.status === 'open' ? 'open' : 'closed',
  closedFor: (flag?.businessOverrides ?? []).filter((override) => !override.value).length,
  openFor: (flag?.businessOverrides ?? []).filter((override) => override.value).length,
})

// Only reads. Without a key, or without an answer, every state is unknown and the reason is told.
export const flagStates = async (names: readonly string[]): Promise<{ flags: FlagState[]; problem: string | null }> => {
  try {
    const all = await readWith(await requireProductionKey())
    return { flags: names.map((name) => stateOf(name, flagIn(all, name))), problem: null }
  } catch (error) {
    return { flags: names.map((name) => ({ key: name, state: 'unknown', closedFor: 0, openFor: 0 })), problem: error instanceof Error ? error.message : String(error) }
  }
}

// Only ever called for a click on the release sheet. It opens one existing flag, and never closes, makes or changes anything else.
export const openInProduction = async (name: string): Promise<string> => {
  if (!isFlagKey(name)) throw new Error('This is not the name of a flag')
  const key = await requireProductionKey()
  const before = flagIn(await readWith(key), name)
  if (!before) throw new Error(`${name} is not in production Backoffice. Create it there first`)
  if (before.status === 'open') return 'was open already'
  const wanted = withOpened(before, key.email)
  const answer = await ask(key, `/v2/feature-flags/${encodeURIComponent(before.id)}`, wanted).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
  // Backoffice may have changed it also when its answer got lost, so what counts is what it says now.
  const after = flagIn(await readWith(key), name)
  if (after?.status !== 'open') {
    if (typeof answer === 'string') throw new Error(`Not opened: ${answer}`)
    throw new Error(`Not opened: production Backoffice answered ${answer.status} ${(await answer.text()).slice(0, 120)}`.trim())
  }
  const { closedFor } = stateOf(name, after)
  return closedFor > 0 ? `open, but still closed for ${closedFor} business${closedFor === 1 ? '' : 'es'}` : 'open for everybody'
}
