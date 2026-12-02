import { useEffect, useState } from 'react'
import { fetchFileSource } from '../api'
import type { DiffLine } from '../lib/diff'
import { highlightLines, languageFor } from '../lib/highlight'

export interface FileSource {
  lines: string[]
  html: Map<number, string>
}

export interface SourceRef {
  ref: string
  sha: string
}

const cache = new Map<string, Promise<FileSource>>()

export const loadFileSource = (source: SourceRef, path: string): Promise<FileSource> => {
  const key = `${source.ref}@${source.sha}:${path}`
  const cached = cache.get(key)
  if (cached) return cached
  const loading = fetchFileSource(source.ref, path, source.sha).then(async ({ lines }) => {
    const asDiffLines: DiffLine[] = lines.map((text, position) => ({
      idx: position + 1,
      kind: 'ctx',
      text,
      oldNo: null,
      newNo: position + 1,
      key: '',
    }))
    return { lines, html: await highlightLines(asDiffLines, languageFor(path)) }
  })
  loading.catch(() => cache.delete(key))
  cache.set(key, loading)
  return loading
}

export const useFileSource = (source: SourceRef | undefined, path: string, wanted: boolean) => {
  const [result, setResult] = useState<FileSource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ref = source?.ref
  const sha = source?.sha
  useEffect(() => {
    setResult(null)
    setError(null)
    if (!wanted || !ref || !sha) return
    let current = true
    loadFileSource({ ref, sha }, path)
      .then((loaded) => current && setResult(loaded))
      .catch((failure: unknown) => current && setError(failure instanceof Error ? failure.message : String(failure)))
    return () => {
      current = false
    }
  }, [ref, sha, path, wanted])
  return { source: result, error }
}
