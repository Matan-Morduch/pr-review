import { useEffect, useState } from 'react'
import { isGone } from '../lib/goneFile'
import { type FileSource, loadFileSource, type SourceRef } from './useFileSource'

const NONE: ReadonlyMap<string, FileSource> = new Map()

export const useFileSources = (source: SourceRef | undefined, paths: string[]): ReadonlyMap<string, FileSource> => {
  const [loaded, setLoaded] = useState<{ token: string; sources: ReadonlyMap<string, FileSource> }>({ token: '', sources: NONE })
  const ref = source?.ref
  const sha = source?.sha
  const wanted = paths.join('\n')
  const token = `${ref}@${sha}\n${wanted}`
  useEffect(() => {
    if (!ref || !sha || wanted === '') return
    let current = true
    for (const path of wanted.split('\n')) {
      loadFileSource({ ref, sha }, path)
        .then((file) => {
          if (!current) return
          setLoaded((before) => ({ token, sources: new Map([...(before.token === token ? before.sources : NONE), [path, file]]) }))
        })
        .catch((failure: unknown) => {
          if (!isGone(failure)) console.error('[pr-review] could not read', path, failure)
        })
    }
    return () => {
      current = false
    }
  }, [ref, sha, wanted, token])
  return loaded.token === token ? loaded.sources : NONE
}
