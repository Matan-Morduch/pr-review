import { useCallback, useId, useState } from 'react'
import { fetchSlackChannels, loadSlackChannels } from '../../api'
import type { SlackChannelsView } from '../../hub/slackChannels'
import { channelProblem, cleanChannel, hasChannel, sameChannel } from '../../lib/channelNames'
import { useTopic } from '../../lib/stream/useTopic'
import { Btn, Problem } from '../ui/kit'
import { messageOf } from './parts'

const LIST_TOPICS = ['slack-channels', 'runs']

// The names to choose from. Claude reads them from Slack when you ask; without them you type the name.
export const useChannelNames = (ticket: string | null) => {
  const [view, setView] = useState<SlackChannelsView | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const refetch = useCallback(
    () =>
      fetchSlackChannels().then(
        (answer) => {
          setView(answer)
          setProblem(null)
        },
        (failure: unknown) => setProblem(messageOf(failure)),
      ),
    [],
  )
  useTopic(LIST_TOPICS, refetch, { downMs: 5000 })
  const id = useId()
  return { id, names: view?.channels ?? [], reading: view?.loading === true, problem: problem ?? view?.error ?? null, read: () => loadSlackChannels(ticket).then(setView) }
}

export type ChannelNames = ReturnType<typeof useChannelNames>

export const ReadChannelNames = ({ list }: { list: ChannelNames }) => (
  <>
    <datalist id={list.id}>
      {list.names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
    <div className="sf-line">
      <span className="sf-muted sf-small">
        {list.reading
          ? 'Claude is reading the channel names from Slack. It takes about a minute.'
          : (list.problem ?? (list.names.length > 0 ? `${list.names.length} channel names to choose from.` : 'Type a channel name, or let Claude read the names from Slack.'))}
      </span>
      <Btn look="ghost" disabled={list.reading} onClick={list.read} busyText="Starting…">
        {list.names.length > 0 ? 'Read the names again' : 'Read the names'}
      </Btn>
    </div>
  </>
)

export const withTyped = (channels: readonly string[], typed: string): string[] => {
  if (typed.trim() === '') return [...channels]
  const name = cleanChannel(typed)
  if (!name) throw new Error(channelProblem(typed.trim()))
  return hasChannel(channels, name) ? [...channels] : [...channels, name]
}

interface PickerProps {
  label: string
  channels: readonly string[]
  list: ChannelNames
  typed: string
  setTyped: (text: string) => void
  // Rejects when it was not saved: the name then stays in the box.
  onChange: (channels: string[]) => Promise<unknown>
  none: string
}

export const ChannelPicker = ({ label, channels, list, typed, setTyped, onChange, none }: PickerProps) => {
  const [problem, setProblem] = useState<string | null>(null)
  const change = async (next: () => string[], after?: () => void) => {
    setProblem(null)
    try {
      await onChange(next())
      after?.()
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }
  const add = () => change(() => withTyped(channels, typed), () => setTyped(''))
  return (
    <div className="sf-people" role="group" aria-label={label}>
      <div className="sf-chips">
        {channels.map((channel) => (
          <span className="sf-chip" key={channel}>
            {channel}{' '}
            <Btn look="ghost" className="sf-x" aria-label={`Remove ${channel} from ${label}`} onClick={() => change(() => channels.filter((one) => !sameChannel(one, channel)))}>
              ×
            </Btn>
          </span>
        ))}
        {channels.length === 0 && <span className="sf-muted">{none}</span>}
      </div>
      <div className="sf-add-channel">
        <input
          list={list.id}
          value={typed}
          placeholder="#channel-name"
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          aria-label={`Add a channel to ${label}`}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (typed.trim() !== '') void add()
          }}
        />
        <Btn disabled={typed.trim() === ''} onClick={add} busyText="Adding…">
          Add
        </Btn>
      </div>
      <Problem>{problem}</Problem>
    </div>
  )
}
