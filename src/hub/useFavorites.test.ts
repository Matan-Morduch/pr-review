import { beforeEach, expect, it, vi } from 'vitest'
import type { Favorite } from './favorites'

const pin = (id: string): Favorite => ({ kind: 'ticket', id })
let stored: Favorite[]
let answers: boolean

beforeEach(() => {
  vi.resetModules()
  stored = [pin('A-1'), pin('A-2')]
  answers = true
  const kept = new Map([['pr-review.favorites', JSON.stringify([pin('A-1')])]])
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } })
  vi.stubGlobal('fetch', async (_path: string, init?: RequestInit) => {
    if (!answers) throw new Error('offline')
    if (init?.method && init.method !== 'GET') stored = (JSON.parse(String(init.body)) as { items: Favorite[] }).items
    return new Response(JSON.stringify({ items: stored }), { headers: { 'Content-Type': 'application/json' } })
  })
})
const ids = () => stored.map((item) => 'id' in item && item.id)

it('a pin made before the stored list is here does not drop what another device pinned', async () => {
  const { toggleStored } = await import('./useFavorites')
  await toggleStored(pin('A-3'))
  await vi.waitFor(() => expect(ids()).toHaveLength(3))
  expect(new Set(ids())).toEqual(new Set(['A-1', 'A-2', 'A-3']))
})

it('a pin that another device set already stays set', async () => {
  const { toggleStored } = await import('./useFavorites')
  await toggleStored(pin('A-2'))
  expect(ids()).toEqual(['A-1', 'A-2'])
})

it('saves nothing when the stored list cannot be read', async () => {
  const { toggleStored } = await import('./useFavorites')
  answers = false
  await toggleStored(pin('A-3'))
  expect(ids()).toEqual(['A-1', 'A-2'])
})
