import { ActivityPage } from './activity/ActivityPage'
import { DeployPage } from '../deploy/DeployPage'
import { WorkPage } from './work/WorkPage'
import { FoldCheckPage } from './review/FoldCheckPage'
import { Empty, Title } from './ui/kit'
import { ItemPage } from './item/ItemPage'
import { type Route, routeOf } from './shell/routes'
import { SetupPage } from './setup/SetupPage'
import { SettingsPage } from './settings/SettingsPage'
import { Shell } from './shell/Shell'

const TITLES: Record<Route['at'], string> = { work: 'Work', activity: 'Activity', deploy: 'Deploy', settings: 'Settings', item: 'Work item', setup: 'Setup' }

const Soon = ({ route }: { route: Route }) => (
  <div className="sf-page">
    <Title title={TITLES[route.at]} />
    <Empty title="Not built yet">Use the pages you know until this one is ready.</Empty>
  </div>
)

const pageOf = (route: Route) => {
  if (route.at === 'item') return <ItemPage id={route.id} show={route.show} />
  if (route.at === 'work') return route.check === 'fold' ? <FoldCheckPage /> : <WorkPage view={route.view} />
  if (route.at === 'activity') return <ActivityPage key={route.view} view={route.view} />
  if (route.at === 'settings') return <SettingsPage section={route.section} />
  if (route.at === 'deploy') return <DeployPage setup={route.setup === true} />
  return <Soon route={route} />
}

export const factoryPage = (search: string) => {
  const route = routeOf(search)
  if (route?.at === 'setup') return <SetupPage step={route.step} />
  return route ? <Shell route={route}>{pageOf(route)}</Shell> : null
}
