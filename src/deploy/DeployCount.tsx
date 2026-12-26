import { useResource } from '../factory/shell/api'
import type { DeployView } from './deployState'
import './deploy.css'

// Beside Deploy in the places: how many commits wait for production, as the last dry run saw them.
export const DeployCount = () => {
  const view = useResource<DeployView>('/deploy', 60_000).data
  if (!view) return null
  if (view.freeze?.on)
    return (
      <span className="sf-failed" title="Deploy freeze: nobody can deploy to production now">
        ■ freeze
      </span>
    )
  if (view.running) return <span className="sf-spin" role="img" aria-label={view.running.kind === 'deploy' ? 'deploying' : 'checking what waits for production'} />
  return view.count > 0 ? (
    <span className="sf-deploy-count" aria-label={`${view.count} commits waiting to go to production`}>
      · {view.count}
    </span>
  ) : null
}
