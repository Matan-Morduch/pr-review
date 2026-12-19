import { type ComponentType, type ReactNode, useEffect, useRef } from 'react'
import { canGoBack } from '../../lib/pageHistory'
import { useSharedSettings } from '../../lib/settings'
import { START_QUIET_HOURS } from '../quietHours'
import { go } from '../shell/Shell'
import { placeLink } from '../shell/routes'
import { Btn, Loading, Problem, Title, Trouble } from '../ui/kit'
import { DeploySettings } from '../../deploy/DeploySettings'
import { Device } from './Device'
import { General } from './General'
import { InboxSection } from './InboxSection'
import { Integrations } from './Integrations'
import { Keyboard } from './Keyboard'
import { Machines } from './Machines'
import type { SharedSettings } from './model'
import { Projects } from './ProjectsSection'
import { Review } from './Review'
import './settings.css'

const SECTIONS: { id: string; name: string; page: ComponentType<{ values: SharedSettings }>; own?: true }[] = [
  { id: 'general', name: 'General', page: General },
  { id: 'projects', name: 'Projects', page: Projects },
  { id: 'review', name: 'Review', page: Review },
  { id: 'inbox', name: 'Inbox', page: InboxSection },
  { id: 'integrations', name: 'Integrations', page: Integrations },
  { id: 'machines', name: 'Machines', page: Machines },
  { id: 'deploy', name: 'Deploy', page: DeploySettings },
  { id: 'keyboard', name: 'Keyboard', page: Keyboard },
  { id: 'device', name: 'This device', page: Device, own: true },
]

// Asked once per browser: the shortcuts and clicks here are not the ones the server has.
const WhichOnes = ({ useMine, keepServer }: { useMine: () => Promise<boolean>; keepServer: () => void }) => (
  <div className="sf-card sf-which" role="group" aria-label="Which settings to use">
    <b>Use this device's settings or keep the server's?</b>
    <p className="sf-muted">Shortcuts, clicks and the order of types are different here. They are now shared by every device. Text sizes stay per device.</p>
    <div className="sf-chips">
      <Btn look="primary" onClick={keepServer}>
        Keep the server's
      </Btn>
      <Btn onClick={useMine} busyText="Saving…">
        Use this device's
      </Btn>
    </div>
  </div>
)

const leave = () => (canGoBack() ? window.history.back() : go(placeLink('inbox')))

export const SettingsPage = ({ section }: { section: string }) => {
  const shared = useSharedSettings()
  const current = SECTIONS.find((one) => one.id === section) ?? SECTIONS[0]
  const { link, importMine } = shared
  useEffect(() => {
    if (link === 'import') void importMine({ quietHours: { ...START_QUIET_HOURS, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } })
  }, [link, importMine])
  const nav = useRef<HTMLElement>(null)
  // On a phone the sections are one line that scrolls sideways: the open one is in sight.
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])
  const Page = current.page
  const body = (): ReactNode => {
    if (shared.link === 'choose' && !current.own) return <WhichOnes useMine={shared.useMine} keepServer={shared.keepServer} />
    if (shared.values) return <Page values={shared.values} />
    if (!shared.error) return <Loading />
    return (
      <>
        <Trouble title="The settings could not be read." error={shared.error} />
        <div className="sf-right">
          <Btn onClick={shared.pull}>Try again</Btn>
        </div>
      </>
    )
  }
  return (
    <div className="sf-page sf-settings">
      <Title title="Settings" sub={current.own ? 'Saved on this device only' : 'Saved on the server, for every device'}>
        <Btn look="primary" onClick={leave}>
          Done
        </Btn>
      </Title>
      <div className="sf-sections">
        <nav ref={nav} aria-label="Settings sections">
          {SECTIONS.map((one) => (
            <a key={one.id} href={placeLink('settings', { section: one.id })} aria-current={one === current ? 'page' : undefined}>
              {one.name}
            </a>
          ))}
        </nav>
        <div className="sf-section">
          {shared.values && <Problem>{shared.error}</Problem>}
          {body()}
        </div>
      </div>
    </div>
  )
}
