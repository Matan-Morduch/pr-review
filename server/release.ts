import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanFlags, cleanPictures, MAX_RELEASE_TEXT, parsePosted, postPrompt, RELEASE_CHANNEL, type ReleaseRun, releaseRows, type SentPicture } from '../src/factory/release.ts'
import { parseJobResult } from '../src/hub/jobs.ts'
import { channelProblem, cleanChannel } from '../src/lib/channelNames.ts'
import { currentRun, startRun } from './claude.ts'
import { events } from './events.ts'
import { flagsOfItem, requireItem, tick, whenDone } from './itemActions.ts'
import { findJob } from './jobs.ts'
import { mediaPath } from './media.ts'
import { flagStates, openInProduction, productionKey } from './production.ts'
import { createRowRuns, requireKey } from './rowRuns.ts'
import { DATA_DIR, HttpError } from './store.ts'
import { runRemoteNode } from './vm.ts'
import { slackRunPlace } from './work.ts'

const runs = createRowRuns<ReleaseRun>(path.join(DATA_DIR, 'item-releases.json'))
const MAX_BYTES = 30 * 1024 * 1024

// What the sheet needs once: the flags of the item, and what production says about them. It changes nothing.
export const loadRelease = async (url: URL) => {
  const item = await requireItem(url.searchParams.get('id'))
  const typed = cleanFlags(url.searchParams.getAll('flag'))
  const found = await flagsOfItem(item)
  const [{ flags, problem }, key] = await Promise.all([flagStates([...new Set([...found.flags, ...typed])]), productionKey()])
  return { flags, flagNote: found.flagNote, key, problem }
}

export const releaseRun = async (url: URL) => {
  const item = await requireItem(url.searchParams.get('id'))
  return { run: await runs.find(url.searchParams.get('key') ?? '', item.id) }
}

export const lastRelease = async (url: URL) => {
  const item = await requireItem(url.searchParams.get('id'))
  return { run: await runs.last(item.id) }
}

const PUT_FILES = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), 'pr-review-media', INPUT.folder)
fs.mkdirSync(dir, { recursive: true })
const paths = INPUT.files.map(({ name, data }) => {
  const file = path.join(dir, name)
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  return file
})
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ paths }))
`

// The pictures were made on the project's machine; the message goes out from the one with Slack.
const picturesOn = async (host: string, run: ReleaseRun): Promise<SentPicture[]> => {
  if (run.pictures.length === 0 || !run.job) return []
  const { job } = run
  const files = await Promise.all(run.pictures.map(async ({ file }) => ({ name: file.replaceAll('/', '-'), bytes: await readFile(mediaPath(job, file)).catch(() => Promise.reject(new Error(`The picture ${file} is gone. Prepare the message again`))) })))
  if (files.reduce((sum, { bytes }) => sum + bytes.length, 0) > MAX_BYTES) throw new Error('The pictures are over 30 MB together. Take one out')
  const { paths } = await runRemoteNode<{ paths: string[] }>(PUT_FILES, { folder: `release-${job}`, files: files.map(({ name, bytes }) => ({ name, data: bytes.toString('base64') })) }, host)
  return run.pictures.map(({ title }, at) => ({ path: paths[at], title, bytes: files[at].bytes.length }))
}

const send = async (run: ReleaseRun): Promise<string> => {
  const key = `release:${run.item}`
  if (currentRun(key)?.status === 'running') throw new Error('A message about this is being sent already')
  const place = await slackRunPlace()
  const pictures = await picturesOn(place.host, run)
  startRun(key, { kind: 'release-post', prompt: postPrompt({ channel: run.channel, text: run.text, pictures }), path: place.root, sessionId: randomUUID(), resume: false, host: place.host })
  await whenDone(key)
  const done = currentRun(key)
  const posted = parsePosted(done?.status === 'done' ? parseJobResult(done.result ?? '') : null)
  if (!('url' in posted)) throw new Error(posted.why || `Claude did not say that it was sent. Look in ${run.channel} before you try again`)
  return posted.url
}

export const startRelease = async (body: Record<string, unknown>) => {
  const item = await requireItem(body.id)
  if (item.kind !== 'feature' || !item.ticket) throw new HttpError(409, 'Only a feature with a ticket is opened here')
  const key = requireKey(body.key)
  return runs.start({
    key,
    item: item.id,
    make: async () => {
      const flags = cleanFlags(body.flags)
      const post = body.post === true
      const rows = releaseRows(flags, post)
      if (rows.length === 0) throw new HttpError(400, 'Pick a flag, or send the message')
      const channel = cleanChannel(body.channel ?? RELEASE_CHANNEL)
      if (post && !channel) throw new HttpError(400, channelProblem(body.channel))
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (post && !text) throw new HttpError(400, 'The message is empty')
      if (text.length > MAX_RELEASE_TEXT) throw new HttpError(400, `The message is longer than ${MAX_RELEASE_TEXT} letters. Slack does not take it in one message`)
      const pictures = post ? cleanPictures(body.pictures) : []
      const job = pictures.length > 0 ? await findJob(typeof body.job === 'string' ? body.job : '') : null
      if (job && (job.kind !== 'release-draft' || job.ticket !== item.ticket)) throw new HttpError(409, 'These pictures belong to another project')
      return { key, item: item.id, flags, channel: channel ?? RELEASE_CHANNEL, text: post ? text : '', job: job?.id ?? null, pictures, rows, results: {}, running: true, at: new Date().toISOString(), inOrder: true }
    },
    doRow: async (row, run) => {
      if (row === 'post') {
        const url = await send(run)
        await runs.patch(key, (before) => ({ ...before, url }))
        events.note({ type: 'slack.sent', by: 'you', where: 'slack', text: `Told ${run.channel} about ${item.ticket}`, item: item.id, ticket: item.ticket ?? undefined, url })
        return 'sent'
      }
      const flag = row.slice('flag:'.length)
      const note = await openInProduction(flag)
      events.note({ type: 'flag.opened', by: 'you', where: 'app', text: `${flag} in production: ${note}`, item: item.id, ticket: item.ticket ?? undefined })
      // The Close sheet asks whether the flag is open; this is the answer.
      await tick(item, row)
      return note
    },
    after: async () => undefined,
  })
}
