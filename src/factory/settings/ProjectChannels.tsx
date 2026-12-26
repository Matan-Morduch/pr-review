import { ChannelPicker, ReadChannelNames, useChannelNames, withTyped } from './ChannelPicker'
import { Field } from './parts'

export interface ChannelsDraft {
  readChannels: string[]
  // Typed and not added yet: saving adds it, so it is not lost.
  typed: string
  slackChannel: string
}

export const channelsDraft = (project: { readChannels: string[]; slackChannel: string | null }): ChannelsDraft => ({ readChannels: project.readChannels, typed: '', slackChannel: project.slackChannel ?? '' })

// Only what changed, as the server wants it. Throws when the typed name is not a channel name.
export const changedChannelsOf = (draft: ChannelsDraft, project: { readChannels: string[]; slackChannel: string | null }): { readChannels?: string[]; slackChannel?: string } => {
  const readChannels = withTyped(draft.readChannels, draft.typed)
  return {
    ...(readChannels.join() !== project.readChannels.join() ? { readChannels } : {}),
    ...(draft.slackChannel.trim() !== (project.slackChannel ?? '') ? { slackChannel: draft.slackChannel } : {}),
  }
}

// The Slack channels of one project: any number to read, one to post in.
export const ProjectChannels = ({ ticket, draft, setDraft }: { ticket: string; draft: ChannelsDraft; setDraft: (draft: ChannelsDraft) => void }) => {
  const list = useChannelNames(ticket)
  return (
    <>
      <div className="sf-field">
        <span>Read requests and compare the spec</span>
        <ChannelPicker
          label="the channels to read"
          channels={draft.readChannels}
          list={list}
          typed={draft.typed}
          setTyped={(typed) => setDraft({ ...draft, typed })}
          onChange={async (readChannels) => setDraft({ ...draft, readChannels, typed: '' })}
          none="No channel: Claude does not read Slack for this project."
        />
        <span className="sf-muted sf-small">Claude only reads here. It writes nothing.</span>
      </div>
      <Field label="Ask product in" note="One channel. Claude posts your questions here after you say yes.">
        <input list={list.id} value={draft.slackChannel} placeholder="#channel-name" spellCheck={false} autoCapitalize="none" autoComplete="off" onChange={(event) => setDraft({ ...draft, slackChannel: event.target.value })} />
      </Field>
      <ReadChannelNames list={list} />
    </>
  )
}
