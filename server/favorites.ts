import path from 'node:path'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import type { Favorite } from '../src/hub/favorites.ts'

const FILE = path.join(DATA_DIR, 'favorites.json')
const MAX_FAVORITES = 200
const PR_REF = /^[\w.-]+\/[\w.-]+#\d+$/
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

const clean = (value: unknown): Favorite[] =>
  (Array.isArray(value) ? value : [])
    .flatMap((entry): Favorite[] => {
      const item = entry as Partial<Record<'kind' | 'ref' | 'id', unknown>> | null
      if (item?.kind === 'pr' && typeof item.ref === 'string' && PR_REF.test(item.ref)) return [{ kind: 'pr', ref: item.ref }]
      if (item?.kind === 'ticket' && typeof item.id === 'string' && TICKET.test(item.id)) return [{ kind: 'ticket', id: item.id }]
      return []
    })
    .slice(0, MAX_FAVORITES)

export const loadFavorites = async () => ({ items: clean(((await readJson(FILE)) as { items?: unknown } | null)?.items) })

export const saveFavorites = async (body: Record<string, unknown>) => {
  const items = clean(body.items)
  await writeJson(FILE, { items })
  return { items }
}
