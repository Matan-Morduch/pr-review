import { useCallback, useEffect, useState } from 'react'
import { type EvidencePlugin, fetchEvidencePlugin, type PrData } from '../api'
import { formatPrRef } from '../lib/prRef'
import { type Explain, type ExplainNews, useExplain } from './useExplain'
import { WALKTHROUGH_KINDS, type WalkthroughKind, walkthroughKind } from './walkthroughKind'

const KIND_KEY = 'pr-review.walkthrough-kind'

const readKinds = (): Record<string, unknown> => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KIND_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? { ...stored } : {}
  } catch {
    return {}
  }
}

const keepKind = (ref: string, kind: WalkthroughKind) => {
  const { [ref]: _before, ...others } = readKinds()
  try {
    window.localStorage.setItem(KIND_KEY, JSON.stringify(kind === 'code' ? others : { ...others, [ref]: kind }))
  } catch {
    return
  }
}

export interface Walkthrough {
  kind: WalkthroughKind
  choose: (kind: WalkthroughKind) => void
  shown: Explain
  running: boolean
  news: ExplainNews
  newsOf: (kind: WalkthroughKind) => ExplainNews
  plugin: EvidencePlugin | null
  pluginError: string | null
  lookAgain: () => Promise<void>
}

/** The two walkthrough pages of a PR and which of them you look at. The choice is kept per PR. */
export const useWalkthrough = (data: PrData | null, open: boolean): Walkthrough => {
  const ref = data ? formatPrRef(data.ref) : null
  const [chosen, setChosen] = useState<{ ref: string; kind: WalkthroughKind } | null>(null)
  const kind = ref === null ? 'code' : chosen?.ref === ref ? chosen.kind : walkthroughKind(readKinds()[ref])
  const pages: Record<WalkthroughKind, Explain> = {
    code: useExplain(data, open && kind === 'code', 'code'),
    tests: useExplain(data, open && kind === 'tests', 'tests'),
  }
  const [found, setFound] = useState<{ ref: string; plugin: EvidencePlugin | null; error: string | null } | null>(null)
  const lookAgain = useCallback(async () => {
    if (!ref) return
    const next = await fetchEvidencePlugin(ref).then(
      (plugin) => ({ ref, plugin, error: null }),
      (failure: unknown) => ({ ref, plugin: null, error: failure instanceof Error ? failure.message : String(failure) }),
    )
    setFound((before) => (next.error && before?.ref === ref && before.plugin ? before : next))
  }, [ref])
  const looks = open && kind === 'tests'
  useEffect(() => {
    if (looks) void lookAgain()
  }, [looks, lookAgain])
  const news = WALKTHROUGH_KINDS.map((each) => pages[each].news)
  return {
    kind,
    choose: (next) => {
      if (!ref) return
      keepKind(ref, next)
      setChosen({ ref, kind: next })
    },
    shown: pages[kind],
    running: pages.code.running || pages.tests.running,
    news: news.find((each) => each === 'ready') ?? news.find((each) => each !== null) ?? null,
    newsOf: (each) => pages[each].news,
    plugin: found?.ref === ref ? found.plugin : null,
    pluginError: found?.ref === ref ? found.error : null,
    lookAgain,
  }
}
