import { createServer, type RequestListener, type Server } from 'node:http'

const HERE_ALREADY = new Set(['127.0.0.1', 'localhost', '0.0.0.0', '::', '::1'])

export const needsLoopback = (host: string): boolean => !HERE_ALREADY.has(host)

// `tailscale serve` hands requests only to 127.0.0.1, and the app listens on the Tailscale address. This answers on
// both, with the same checks, and opens nothing to the network.
export const alsoOnLoopback = (host: string, port: number, listener: RequestListener): Server | null => {
  if (!needsLoopback(host)) return null
  const server = createServer(listener)
  server.on('error', (error) => console.error(`[pr-review] could not also answer on 127.0.0.1:${port}, so HTTPS through tailscale serve will not work:`, error.message))
  server.listen(port, '127.0.0.1')
  return server
}
