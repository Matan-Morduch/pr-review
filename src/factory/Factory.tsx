import { WorkPage } from './work/WorkPage'
import { Empty, Title } from './ui/kit'
import { type Route, routeOf } from './shell/routes'
import { Shell } from './shell/Shell'

const TITLES: Record<Route['at'], string> = { inbox: 'Inbox', work: 'Work', activity: 'Activity', settings: 'Settings', item: 'Work item' }

const Soon = ({ route }: { route: Route }) => (
  <div className="sf-page">
    <Title title={TITLES[route.at]} />
    <Empty title="Not built yet">Use the pages you know until this one is ready.</Empty>
  </div>
)

const pageOf = (route: Route) => (route.at === 'work' ? <WorkPage view={route.view} /> : <Soon route={route} />)

export const factoryPage = (search: string) => {
  const route = routeOf(search)
  return route ? <Shell route={route}>{pageOf(route)}</Shell> : null
}
