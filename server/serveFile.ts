import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError } from './store.ts'

/** Sends a file, or the part a video player asks for. */
export const serveFile = async (req: IncomingMessage, res: ServerResponse, full: string, type: string, missing: string): Promise<void> => {
  const info = await stat(full).catch(() => null)
  if (!info?.isFile()) throw new HttpError(404, missing)
  const headers = { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (range && (range[1] !== '' || range[2] !== '')) {
    const start = range[1] === '' ? Math.max(0, info.size - Number(range[2])) : Number(range[1])
    const end = range[1] !== '' && range[2] !== '' ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
    if (start > end || start >= info.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` })
      res.end()
      return
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1 })
    createReadStream(full, { start, end }).pipe(res)
    return
  }
  res.writeHead(200, { ...headers, 'Content-Length': info.size })
  createReadStream(full).pipe(res)
}

export const serveOrSay = (res: ServerResponse, work: Promise<void>): void =>
  void work.catch((error: unknown) => {
    res.writeHead(error instanceof HttpError ? error.status : 500, { 'Content-Type': 'text/plain' })
    res.end(error instanceof Error ? error.message : 'failed')
  })
