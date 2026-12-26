import { type ReactNode, useEffect, useRef } from 'react'
import { canGoBack } from '../../lib/pageHistory'
import { useSharedSettings } from '../../lib/settings'
import { go } from '../shell/Shell'
import { placeLink } from '../shell/routes'
import { Btn, Loading, Problem, Title, Trouble } from '../ui/kit'
import { PARTS } from './pages'
import { type PartId, placeOfSection, SHOWN_PAGES } from './place'
import { stayAt } from './stayAt'
import './settings.css'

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

const leave = () => (canGoBack() ? window.history.back() : go(placeLink('work')))

export const SettingsPage = ({ section }: { section: string }) => {
  const shared = useSharedSettings()
  const { page, part: wanted } = placeOfSection(section)
  const { link, importMine } = shared
  useEffect(() => {
    if (link === 'import') void importMine()
  }, [link, importMine])
  const nav = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // On a phone the pages are one line that scrolls sideways: the open one is in sight.
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [page])
  const asksWhich = shared.link === 'choose'
  const isReady = shared.values !== null && !asksWhich
  useEffect(() => {
    const part = wanted && isReady ? document.getElementById(`settings-${wanted}`) : null
    return part && content.current ? stayAt(part, content.current) : undefined
  }, [wanted, isReady])
  const { values } = shared
  const partOf = (id: string): ReactNode => {
    const { part: Part, own } = PARTS[id as PartId]
    return values && (own || !asksWhich) ? (
      <div className="sf-block" id={`settings-${id}`} key={id}>
        <Part values={values} />
      </div>
    ) : null
  }
  return (
    <div className="sf-page sf-settings">
      <Title title="Settings">
        <Btn look="primary" onClick={leave}>
          Done
        </Btn>
      </Title>
      <div className="sf-sections">
        <nav ref={nav} aria-label="Settings sections">
          {SHOWN_PAGES.map((one) => (
            <a key={one.id} href={placeLink('settings', { section: one.id })} aria-current={one === page ? 'page' : undefined}>
              {one.name}
            </a>
          ))}
        </nav>
        <div className="sf-section" ref={content}>
          {values && <Problem>{shared.error}</Problem>}
          {values && asksWhich && <WhichOnes useMine={shared.useMine} keepServer={shared.keepServer} />}
          {page.parts.map(partOf)}
          {!values && !shared.error && <Loading />}
          {!values && shared.error && (
            <>
              <Trouble title="The settings could not be read." error={shared.error} />
              <div className="sf-right">
                <Btn onClick={shared.pull}>Try again</Btn>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
