import { useState } from 'react'
import { type AlertChannels, isWatching } from '../../hub/alertChannels'
import { call, useResource } from '../shell/api'
import { Label, Loading, Trouble } from '../ui/kit'
import { ChannelPicker, ReadChannelNames, useChannelNames } from './ChannelPicker'

const PATH = '/settings/alert-channels'

// The Slack channels the whole app watches. The channels of one project are in ProjectChannels.
export const SlackAlerts = () => {
  const saved = useResource<AlertChannels>(PATH)
  const list = useChannelNames(null)
  const [alert, setAlert] = useState('')
  const [escalation, setEscalation] = useState('')
  const save = async (change: Partial<AlertChannels>) => {
    await call(PATH, change, 'PUT')
    await saved.reload()
  }
  const { data } = saved
  return (
    <>
      <Label>Slack</Label>
      {!data && (saved.error ? <Trouble error={saved.error} /> : <Loading />)}
      {data && (
        <div className="sf-card sf-slack">
          <p className="sf-muted">
            {isWatching(data) ? 'On. Claude reads these channels every hour, and each reading uses your Claude plan. New alerts appear in Work. To turn it off, remove all channels.' : 'Off. No channel is chosen, so Claude does not read Slack for alerts. When you add one, Claude reads it every hour, and each reading uses your Claude plan.'}
          </p>
          <div>
            <b>Watch for alerts</b>
            <p className="sf-muted sf-small">Messages from monitoring tools, bots and people.</p>
            <ChannelPicker label="alerts" channels={data.alerts} list={list} typed={alert} setTyped={setAlert} onChange={(alerts) => save({ alerts })} none="No channel" />
          </div>
          <div>
            <b>Watch for escalations</b>
            <p className="sf-muted sf-small">Every message counts as one. They come first in the list.</p>
            <ChannelPicker label="escalations" channels={data.escalations} list={list} typed={escalation} setTyped={setEscalation} onChange={(escalations) => save({ escalations })} none="No channel" />
          </div>
          <ReadChannelNames list={list} />
        </div>
      )}
    </>
  )
}
