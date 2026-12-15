import { fetchConversation, fetchPr, type PrData } from '../api'
import { formatPrRef } from './prRef'
import type { TimelineItem } from './timeline'
import type { ViewedWire } from './viewed'

const MAX_ENTRIES = 40
const PREFETCH_FRESH_MS = 30_000

interface Entry {
  data: PrData
  at: number
}

const prs = new Map<string, Entry>()
const canonicalOf = new Map<string, string>()
const conversations = new Map<string, TimelineItem[]>()
const loading = new Map<string, Promise<PrData>>()

const keyOf = (ref: string) => canonicalOf.get(ref.trim()) ?? ref.trim()

export const cachedPr = (ref: string): PrData | null => prs.get(keyOf(ref))?.data ?? null

export const cachedConversation = (ref: string): TimelineItem[] | null => conversations.get(keyOf(ref)) ?? null

const remember = (ref: string, data: PrData) => {
  const canonical = formatPrRef(data.ref)
  canonicalOf.set(ref.trim(), canonical)
  prs.delete(canonical)
  prs.set(canonical, { data, at: Date.now() })
  for (const oldest of [...prs.keys()].slice(0, Math.max(0, prs.size - MAX_ENTRIES))) {
    prs.delete(oldest)
    conversations.delete(oldest)
  }
}

export const rememberViewed = (ref: string, viewed: ViewedWire) => {
  const entry = prs.get(keyOf(ref))
  if (entry) prs.set(keyOf(ref), { ...entry, data: { ...entry.data, viewed } })
}

export const loadPr = (ref: string): Promise<PrData> => {
  const key = keyOf(ref)
  const running = loading.get(key)
  if (running) return running
  const request = fetchPr(ref, { kept: !prs.has(key) })
    .then((data) => {
      remember(ref, data)
      return data
    })
    .finally(() => loading.delete(key))
  loading.set(key, request)
  return request
}

export const loadConversation = async (ref: string): Promise<TimelineItem[]> => {
  const { items } = await fetchConversation(ref, { kept: !conversations.has(keyOf(ref)) })
  if (prs.has(keyOf(ref))) conversations.set(keyOf(ref), items)
  return items
}

export const prefetchPr = (ref: string) => {
  const entry = prs.get(keyOf(ref))
  if (entry && Date.now() - entry.at < PREFETCH_FRESH_MS) return
  void loadPr(ref)
    .then(() => loadConversation(ref))
    .catch(() => undefined)
}

export const sameDiff = (a: PrData, b: PrData): boolean => JSON.stringify([a.pr, a.files]) === JSON.stringify([b.pr, b.files])

export const sameViewed = (a: ViewedWire, b: ViewedWire): boolean => JSON.stringify(a) === JSON.stringify(b)
