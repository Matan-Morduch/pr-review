import type { ServerResponse } from 'node:http'
import { listen } from './topics.ts'

const KEEP_ALIVE_MS = 20_000

export const openStream = (response: ServerResponse): void => {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  })
  const send = (message: unknown) => response.write(`data: ${JSON.stringify(message)}\n\n`)
  const stop = listen(send)
  // A message, not a comment: the browser must be able to tell a quiet stream from a dead one.
  const keepAlive = setInterval(() => send({ type: 'beat' }), KEEP_ALIVE_MS)
  response.on('close', () => {
    clearInterval(keepAlive)
    stop()
  })
}
