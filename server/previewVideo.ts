import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { runRemoteNode, syncTool } from './vm.ts'

const TOOL = path.resolve('tools', 'preview-video.cjs')
const SETUP_MS = 15 * 60_000

const SETUP_SCRIPT = String.raw`
const { setup } = require(INPUT.path)
setup().then(
  () => process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok: true })),
  (error) => process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok: false, why: String((error && error.stderr) || (error && error.message) || error).slice(-300) })),
)
`

const CHECK_SCRIPT = String.raw`
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok: require(INPUT.path).hasVoice() }))
`

const syncRecorder = async (host: string) => syncTool('preview-video.cjs', await readFile(TOOL, 'utf8'), host)

const installing = new Map<string, Promise<void>>()

// The first videos of a machine get it the voice (about 400 MB, in ~/.pr-review/voice). It takes minutes, so it goes before the job. Without it the videos have captions only.
export const getVoice = (host: string): Promise<void> => {
  if (process.env.PR_REVIEW_SANDBOX) return Promise.resolve()
  const busy = installing.get(host)
  if (busy) return busy
  const work = (async () => {
    const tool = await syncRecorder(host)
    const made = await runRemoteNode<{ ok: boolean; why?: string }>(SETUP_SCRIPT, { path: tool.path }, host, SETUP_MS)
    if (!made.ok) throw new Error(made.why)
  })()
    .catch((error: unknown) => console.error(`[pr-review] the voice of the preview videos could not be set up on ${host}`, error))
    .finally(() => installing.delete(host))
  installing.set(host, work)
  return work
}

export const videoToolOn = async (host: string): Promise<{ videoTool: string; voice: 'yes' | 'no' }> => {
  const tool = await syncRecorder(host)
  const { ok } = await runRemoteNode<{ ok: boolean }>(CHECK_SCRIPT, { path: tool.path }, host)
  return { videoTool: tool.path, voice: ok ? 'yes' : 'no' }
}
