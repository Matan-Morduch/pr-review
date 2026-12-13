import type { IncomingHttpHeaders } from 'node:http'

const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Any web page you visit can send a request here, also one without a body. Browsers say where such a request comes from; scripts and the Mac app send no Origin.
export const isFromAnotherSite = (method: string | undefined, headers: IncomingHttpHeaders): boolean => {
  if (READS.has(method ?? 'GET')) return false
  if (headers['sec-fetch-site'] === 'cross-site') return true
  if (headers.origin === undefined) return false
  const from = URL.parse(headers.origin)
  const here = URL.parse(`${from?.protocol ?? 'http:'}//${headers.host ?? ''}`)
  return !from || !here || from.host !== here.host
}
