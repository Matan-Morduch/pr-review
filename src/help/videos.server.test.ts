import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const GITHUB = 'https://api.github.com/repos/Matan-Morduch/pr-review/releases'
let dataDir: string
let release: { id: number; name: string; size: number; url: string }[]
let asked: string[]
let isDown: boolean

const asset = (id: number, name: string, size = 5) => ({ id, name, size, url: `${GITHUB}/assets/${id}` })
const kept = () => readdirSync(path.join(dataDir, 'media', 'how-to-use'))
// A new start of the server: it knows only what is on disk.
const start = async () => {
  vi.resetModules()
  return import('../../server/videos.ts')
}

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'videos-'))
  release = [asset(7, 'review.mp4'), asset(8, 'merge.mp4', 999)]
  asked = []
  isDown = false
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  const bin = mkdtempSync(path.join(tmpdir(), 'videos-bin-'))
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho made-up\n', { mode: 0o755 })
  vi.stubEnv('PATH', `${bin}:/usr/bin:/bin`)
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (isDown) throw new Error('no network')
    if (url === `${GITHUB}/tags/videos`) return Response.json({ assets: release })
    return new Response('movie')
  })
})

describe('the videos of How to use', () => {
  it('gets a video once, also when two pages ask at the same time', async () => {
    const { readyVideo } = await start()
    const both = await Promise.all([readyVideo('review'), readyVideo('review')])
    expect(both).toEqual([{ src: '/api/videos/file?name=review.7.mp4' }, { src: '/api/videos/file?name=review.7.mp4' }])
    await readyVideo('review')
    expect(asked).toEqual([`${GITHUB}/tags/videos`, `${GITHUB}/assets/7`])
    expect(kept()).toEqual(['review.7.mp4'])
  })

  it('takes a replaced video, and drops the old one', async () => {
    await (await start()).readyVideo('review')
    release = [asset(9, 'review.mp4')]
    expect(await (await start()).readyVideo('review')).toEqual({ src: '/api/videos/file?name=review.9.mp4' })
    expect(kept()).toEqual(['review.9.mp4'])
  })

  it('plays the kept video without a network, and says what is wrong when there is none', async () => {
    await (await start()).readyVideo('review')
    isDown = true
    const { readyVideo } = await start()
    expect(await readyVideo('review')).toEqual({ src: '/api/videos/file?name=review.7.mp4' })
    await expect(readyVideo('deploy')).rejects.toThrow('no network')
  })

  it('keeps no half video, and refuses names it does not know', async () => {
    const { readyVideo } = await start()
    await expect(readyVideo('merge')).rejects.toThrow('did not arrive whole')
    await expect(readyVideo('deploy')).rejects.toThrow('not on GitHub yet')
    await expect(readyVideo('../config')).rejects.toThrow('Unknown video')
    expect(() => kept()).toThrow()
  })
})
