import { parsePrRef } from './prRef'

export interface RepoLink {
  href: string
  file?: string
}

export type RepoLinkResolver = (href: string, tag: 'a' | 'img') => RepoLink | null

interface Context {
  ref: string
  sha: string
  filePath: string
  changedPaths: ReadonlySet<string>
}

const NOT_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i

const decode = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

const join = (from: string, target: string) => {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of target.split('/').map(decode)) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

export const repoLinkResolver = ({ ref, sha, filePath, changedPaths }: Context): RepoLinkResolver | undefined => {
  const pr = parsePrRef(ref, '')
  if (!pr) return undefined
  const base = `https://github.com/${pr.owner}/${pr.repo}`
  return (href, tag) => {
    if (!href.trim() || NOT_RELATIVE.test(href)) return null
    const hashAt = href.indexOf('#')
    const hash = hashAt < 0 ? '' : href.slice(hashAt)
    const target = (hashAt < 0 ? href : href.slice(0, hashAt)).split('?')[0]
    const path = join(filePath, target)
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    if (tag === 'img') return { href: `${base}/raw/${sha}/${encoded}` }
    const link = `${base}/${path && !target.endsWith('/') ? 'blob' : 'tree'}/${sha}/${encoded}${hash}`
    return changedPaths.has(path) ? { href: link, file: path } : { href: link }
  }
}
