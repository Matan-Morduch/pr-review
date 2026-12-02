import { useEffect, useState } from 'react'
import type { DiffLine } from '../lib/diff'
import { highlightLines, languageFor } from '../lib/highlight'

export const useHighlighted = (lines: DiffLine[], path: string, enabled: boolean): Map<number, string> | null => {
  const [highlighted, setHighlighted] = useState<Map<number, string> | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    highlightLines(lines, languageFor(path))
      .then((html) => {
        if (current) setHighlighted(html)
      })
      .catch((failure: unknown) => console.error('[pr-review] highlight failed', path, failure))
    return () => {
      current = false
    }
  }, [lines, path, enabled])
  return highlighted
}
