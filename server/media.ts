import { registerTimer } from './timers.ts'
import { spawn } from 'node:child_process'
import { spawnSsh } from './sshGate.ts'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { safeMediaFile } from '../src/hub/devtest.ts'
import { DATA_DIR, HttpError } from './store.ts'
import { sshArgs } from './vm.ts'

const MEDIA_DIR = path.join(DATA_DIR, 'media')
const JOB_ID = /^[0-9a-f-]{36}$/
const KEEP_MS = 30 * 24 * 60 * 60 * 1000
const COPY_TIMEOUT_MS = 10 * 60 * 1000

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.webm': 'video/webm', '.mp4': 'video/mp4' }

const PACK = (id: string) =>
  `d="$HOME/pr-review-media/${id}"; [ -d "$d" ] || exit 0; cd "$d" && find . -maxdepth 2 -type f -size -25M \\( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' -o -iname '*.gif' -o -iname '*.webm' -o -iname '*.mp4' \\) | tar -cf - -T -`

export const copyMedia = async (id: string, host: string): Promise<void> => {
  if (!JOB_ID.test(id)) throw new Error('bad job id')
  const target = path.join(MEDIA_DIR, id)
  await mkdir(target, { recursive: true })
  await new Promise<void>((resolve, reject) => {
    const remote = spawnSsh(sshArgs(PACK(id), host), host, { stdio: ['ignore', 'pipe', 'pipe'] })
    const local = spawn('tar', ['-xf', '-', '-C', target, '--no-same-owner'], { stdio: ['pipe', 'ignore', 'pipe'] })
    remote.stdout.pipe(local.stdin)
    const timer = setTimeout(() => {
      remote.kill()
      local.kill()
      reject(new Error('copying the pictures took too long'))
    }, COPY_TIMEOUT_MS)
    let errors = ''
    remote.stderr.on('data', (chunk) => (errors += chunk))
    local.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 || errors.trim() === '') resolve()
      else reject(new Error(`could not copy the pictures: ${errors.trim().slice(-300)}`))
    })
    remote.on('error', reject)
    local.on('error', reject)
  })
}

const fileOf = (id: string, file: string): string => {
  const safe = safeMediaFile(file)
  if (!JOB_ID.test(id) || !safe) throw new HttpError(400, 'Invalid media file')
  return path.join(MEDIA_DIR, id, safe)
}

export const serveMedia = (req: IncomingMessage, res: ServerResponse, id: string, file: string): void => {
  void (async () => {
    const full = fileOf(id, file)
    const info = await stat(full).catch(() => null)
    if (!info?.isFile()) throw new HttpError(404, 'Not here (yet): pictures are copied when the run finishes')
    const type = TYPES[path.extname(full).toLowerCase()] ?? 'application/octet-stream'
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
  })().catch((error: unknown) => {
    res.writeHead(error instanceof HttpError ? error.status : 500, { 'Content-Type': 'text/plain' })
    res.end(error instanceof Error ? error.message : 'failed')
  })
}

// The pictures a finished job brought back, by file name: read only, so a page can show the ones its answer did not name.
export const mediaFilesOf = async (id: string): Promise<string[]> =>
  JOB_ID.test(id) ? (await readdir(path.join(MEDIA_DIR, id)).catch(() => [] as string[])).filter((file) => safeMediaFile(file) !== '') : []

export const dropOldMedia = async (now: number = Date.now()): Promise<void> => {
  const entries = await readdir(MEDIA_DIR).catch(() => [] as string[])
  for (const entry of entries) {
    if (!JOB_ID.test(entry)) continue
    const info = await stat(path.join(MEDIA_DIR, entry)).catch(() => null)
    if (info && now - info.mtimeMs > KEEP_MS) await rm(path.join(MEDIA_DIR, entry), { recursive: true, force: true })
  }
}

registerTimer({ name: 'media', label: 'Old pictures', everyMs: 6 * 60 * 60 * 1000, safety: 'harmless', run: () => dropOldMedia() })
