import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, startRun } from './claude.ts'
import { machineOfProject } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { repoRoot } from './vm.ts'
import { channelsPrompt, parseChannels, type SlackChannelsView } from '../src/hub/slackChannels.ts'

const FILE = path.join(DATA_DIR, 'slack-channels.json')
const KEY = 'slack-channels'
const MODEL = 'claude-sonnet-5-5'
const DEFAULT_REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

type Stored = Omit<SlackChannelsView, 'loading'>

const read = async (): Promise<Stored> => ({ channels: [], loadedAt: null, error: null, ...((await readJson(FILE)) as Partial<Stored> | null) })

export const slackChannels = async (): Promise<SlackChannelsView> => ({ ...(await read()), loading: currentRun(KEY)?.status === 'running' })

export const loadSlackChannels = async (ticket: string): Promise<SlackChannelsView> => {
  if (currentRun(KEY)?.status === 'running') return slackChannels()
  const machine = await machineOfProject(ticket)
  const cwd = (await repoRoot(DEFAULT_REPO, machine.host)).root
  if (!cwd) throw new HttpError(409, `No clone of ${DEFAULT_REPO} on ${machine.name}, so Claude cannot run there`)
  startRun(KEY, { kind: 'slack-channels', prompt: channelsPrompt, path: cwd, sessionId: randomUUID(), resume: false, host: machine.host, model: MODEL }, (status, result) => {
    void (async () => {
      const channels = status === 'done' ? parseChannels(result) : null
      const before = await read()
      await writeJson(FILE, channels ? { channels, loadedAt: new Date().toISOString(), error: null } : { ...before, error: (status === 'done' ? 'Claude did not return a list of channels' : result).slice(0, 300) })
    })().catch((error: unknown) => console.error('[pr-review] the Slack channel list could not be saved', error))
  })
  return slackChannels()
}
