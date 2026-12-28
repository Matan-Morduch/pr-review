import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ProductionFlag } from '../../src/factory/release.ts'

export interface FakeProduction {
  flags: ProductionFlag[]
  // The next change is answered with an error and not made.
  refuse?: string
  // The key is refused.
  signedOut?: boolean
}

const EMPTY: FakeProduction = { flags: [] }

// A made-up production Backoffice in a file of the sandbox: the same routes, nothing real.
export const productionAnswer = (root: string, method: string, url: URL, cookie: string | null, body: Record<string, unknown>): { status: number; body: unknown } => {
  const file = path.join(root, 'production.json')
  const world = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as FakeProduction) : EMPTY
  if (!/^BoAuthToken=.+/.test(cookie ?? '') || world.signedOut) return { status: 401, body: 'no' }
  const id = /^\/v2\/feature-flags\/(.*)$/.exec(url.pathname)?.[1]
  if (id === undefined) return { status: 404, body: 'no such route' }
  if (method === 'GET' && id === '') return { status: 200, body: { featureFlags: world.flags.filter((flag) => flag.status !== 'deleted') } }
  const found = world.flags.find((flag) => flag.id === decodeURIComponent(id))
  if (!found) return { status: 400, body: 'record not found' }
  if (method === 'GET') return { status: 200, body: found }
  if (world.refuse) return { status: 400, body: world.refuse }
  if (found.key !== body.key) return { status: 400, body: 'KEY_UPDATE_FORBIDDEN' }
  writeFileSync(file, JSON.stringify({ ...world, flags: world.flags.map((flag) => (flag === found ? { ...body, id: found.id } : flag)) }, null, 2))
  return { status: 200, body: found.id }
}
