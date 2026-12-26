import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, startRun } from './claude.ts'
import { machineOfProject } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { repoRoot } from './vm.ts'
import { slackRunPlace } from './work.ts'
import { channelsPrompt, parseChannels, type SlackChannelsView } from '../src/hub/slackChannels.ts'

const FILE = path.join(DATA_DIR, 'slack-channels.json')
const KEY = 'slack-channels'
const DEFAULT_REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

type Stored = Omit<SlackChannelsView, 'loading'>

const read = async (): Promise<Stored> => ({ channels: [], loadedAt: null, error: null, ...((await readJson(FILE)) as Partial<Stored> | null) })

export const slackChannels = async (): Promise<SlackChannelsView> => ({ ...(await read()), loading: currentRun(KEY)?.status === 'running' })

const projectPlace = async (ticket: string): Promise<{ host: string; root: string }> => {
  const machine = await machineOfProject(ticket)
  const { root } = await repoRoot(DEFAULT_REPO, machine.host)
  if (!root) throw new HttpError(409, `The code of ${DEFAULT_REPO} is not on ${machine.name}, so Claude cannot work there`)
  return { host: machine.host, root }
}

export const loadSlackChannels = async (ticket: string | null): Promise<SlackChannelsView> => {
  if (currentRun(KEY)?.status === 'running') return slackChannels()
  const { host, root: cwd } = ticket === null ? await slackRunPlace() : await projectPlace(ticket)
  startRun(KEY, { kind: 'slack-channels', prompt: channelsPrompt, path: cwd, sessionId: randomUUID(), resume: false, host }, (status, result) => {
    void (async () => {
      const channels = status === 'done' ? parseChannels(result) : null
      const before = await read()
      await writeJson(FILE, channels ? { channels, loadedAt: new Date().toISOString(), error: null } : { ...before, error: (status === 'done' ? 'Claude did not return a list of channels' : result).slice(0, 300) })
    })().catch((error: unknown) => console.error('[pr-review] the Slack channel list could not be saved', error))
  })
  return slackChannels()
}
