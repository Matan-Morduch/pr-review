import { ActivityPage } from './activity/ActivityPage'
import { DeployPage } from '../deploy/DeployPage'
import { WorkPage } from './work/WorkPage'
import { FoldCheckPage } from './review/FoldCheckPage'
import { InboxPage } from './inbox/InboxPage'
import { Empty, Title } from './ui/kit'
import { ItemPage } from './item/ItemPage'
import { type Route, routeOf } from './shell/routes'
import { SettingsPage } from './settings/SettingsPage'
import { Shell } from './shell/Shell'

const TITLES: Record<Route['at'], string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', deploy: 'Deploy', settings: 'Settings', item: 'Work item' }

const Soon = ({ route }: { route: Route }) => (
  <div className="sf-page">
    <Title title={TITLES[route.at]} />
    <Empty title="Not built yet">Use the pages you know until this one is ready.</Empty>
  </div>
)

const pageOf = (route: Route) => {
  if (route.at === 'inbox') return route.check === 'fold' ? <FoldCheckPage /> : <InboxPage />
  if (route.at === 'item') return <ItemPage id={route.id} show={route.show} />
  if (route.at === 'work') return <WorkPage view={route.view} />
  if (route.at === 'activity') return <ActivityPage key={route.view} view={route.view} />
  if (route.at === 'settings') return <SettingsPage section={route.section} />
  if (route.at === 'deploy') return <DeployPage setup={route.setup === true} />
  return <Soon route={route} />
}

export const factoryPage = (search: string) => {
  const route = routeOf(search)
  return route ? <Shell route={route}>{pageOf(route)}</Shell> : null
}
