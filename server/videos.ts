import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { FLOWS } from '../src/help/howToUse.ts'
import { serveFile, serveOrSay } from './serveFile.ts'
import { DATA_DIR, githubToken, HttpError } from './store.ts'

// The videos of How to use are files of one release of the app's own repository, called <flow>.mp4. This person's GitHub login reads them.
const RELEASE = 'https://api.github.com/repos/Matan-Morduch/pr-review/releases/tags/videos'
// In `media`, which backups leave out: every copy can get the videos again.
const DIR = path.join(DATA_DIR, 'media', 'how-to-use')
const LIST_MS = 60 * 60_000
const LIST_TIMEOUT_MS = 20_000
const GET_TIMEOUT_MS = 5 * 60_000

interface Asset {
  id: number
  name: string
  size: number
  url: string
}

const ask = async (url: string, accept: string, timeoutMs: number): Promise<Response> => {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${await githubToken()}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'pr-review-local' }, signal: AbortSignal.timeout(timeoutMs) })
  if (response.status === 404) throw new HttpError(404, 'GitHub does not show you the videos. You need access to the repository of the app')
  if (!response.ok) throw new HttpError(502, `GitHub answered ${response.status} for the video`)
  return response
}

let list: { at: number; assets: Promise<Asset[]> } | null = null
const assets = (): Promise<Asset[]> => {
  if (list && Date.now() - list.at < LIST_MS) return list.assets
  const mine = { at: Date.now(), assets: ask(RELEASE, 'application/vnd.github+json', LIST_TIMEOUT_MS).then(async (response) => ((await response.json()) as { assets?: Asset[] }).assets ?? []) }
  list = mine
  mine.assets.catch(() => {
    if (list === mine) list = null
  })
  return mine.assets
}

const flowOf = (id: string): string => {
  if (!FLOWS.some((flow) => flow.id === id)) throw new HttpError(400, 'Unknown video')
  return id
}

// A replaced video gets a new number on GitHub, so its name here changes too.
const keptFiles = async (flow: string): Promise<string[]> => (await readdir(DIR).catch(() => [] as string[])).filter((name) => name.startsWith(`${flow}.`) && name.endsWith('.mp4'))

const get = async (flow: string): Promise<string> => {
  const kept = await keptFiles(flow)
  const found = await assets().catch((error: unknown) => {
    if (kept[0]) return null
    throw error
  })
  if (!found) return kept[0]
  const asset = found.find((one) => one.name === `${flow}.mp4`)
  if (!asset) throw new HttpError(404, 'This video is not on GitHub yet')
  const name = `${flow}.${asset.id}.mp4`
  if (kept.includes(name)) return name
  const bytes = Buffer.from(await (await ask(asset.url, 'application/octet-stream', GET_TIMEOUT_MS)).arrayBuffer())
  if (bytes.length !== asset.size) throw new HttpError(502, 'The video did not arrive whole. Try again')
  await mkdir(DIR, { recursive: true })
  await writeFile(path.join(DIR, `${name}.tmp`), bytes)
  await rename(path.join(DIR, `${name}.tmp`), path.join(DIR, name))
  for (const old of kept) await rm(path.join(DIR, old), { force: true })
  return name
}

const getting = new Map<string, Promise<string>>()
/** Gets the video once and keeps it. Answers with the address the page plays. */
export const readyVideo = async (id: string): Promise<{ src: string }> => {
  const flow = flowOf(id)
  const running = getting.get(flow) ?? get(flow).finally(() => getting.delete(flow))
  getting.set(flow, running)
  return { src: `/api/videos/file?name=${encodeURIComponent(await running)}` }
}

const FILE_NAME = /^[a-z-]+\.\d+\.mp4$/
export const serveVideo = (req: IncomingMessage, res: ServerResponse, name: string): void =>
  serveOrSay(res, FILE_NAME.test(name) ? serveFile(req, res, path.join(DIR, name), 'video/mp4', 'This video is not here. Open it again') : Promise.reject(new HttpError(400, 'Invalid video')))
