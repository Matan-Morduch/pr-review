import { timeAgo } from '../../lib/time'
import type { MutedSubject } from '../inboxTypes'
import { call, useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { Btn, Empty, Group, Label, Row } from '../ui/kit'
import type { SharedSettings } from './model'
import { QuietRow, saveOr } from './parts'

const shortId = (item: string) => item.replace(/^(feature|bug|pr|work):/, '')

export const InboxSection = ({ values }: { values: SharedSettings }) => {
  const { data, error, reload } = useResource<{ muted: MutedSubject[] }>('/settings/muted')
  const unmute = (item: string) => saveOr(call(`/settings/muted?item=${encodeURIComponent(item)}`, undefined, 'DELETE').then(reload))
  return (
    <>
      <Label>Muted subjects</Label>
      {error && !data && <Empty title="The muted subjects could not be read">{error}</Empty>}
      {data && data.muted.length === 0 && <Empty title="Nothing is muted">Mute a subject from its row in the Inbox. It waits here until you bring it back.</Empty>}
      {data && data.muted.length > 0 && (
        <Group label="Muted subjects">
          {data.muted.map(({ item, name, since }) => (
            <Row
              key={item}
              id={item}
              title={name ? `${shortId(item)} ${name}` : shortId(item)}
              href={itemLink(item)}
              detail={`Muted ${timeAgo(since)}${name ? '' : ' · nothing to show right now'}`}
              actions={
                <Btn onClick={() => unmute(item)} aria-label={`Unmute ${shortId(item)}`}>
                  Unmute
                </Btn>
              }
            />
          ))}
        </Group>
      )}
      <Label>Notifications</Label>
      <Group>
        <QuietRow values={values} />
      </Group>
    </>
  )
}
