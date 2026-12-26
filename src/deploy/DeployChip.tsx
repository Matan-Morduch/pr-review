import { useResource } from '../factory/shell/api'
import { placeLink } from '../factory/shell/routes'
import { chipForPr, chipForProject, type DeployView } from './deployState'
import './deploy.css'

const PR_KEY = /^([\w.-]+\/[\w.-]+)#(\d+)$/

// "Waiting for prod deploy" while its commit is in the last dry run; "In production since" only once the deploy machine proved it.
export const DeployChip = ({ prRef, project }: { prRef?: string; project?: string }) => {
  const view = useResource<DeployView>('/deploy', 60_000).data
  if (!view) return null
  const shown = { pending: view.list?.outcome === 'pending' ? view.list.commits : [], shipped: view.shipped }
  const pr = prRef ? PR_KEY.exec(prRef) : null
  const chip = pr ? chipForPr(shown, pr[1], Number(pr[2]), new Date(), view.repo) : project ? chipForProject(shown, project, new Date()) : null
  if (!chip) return null
  return (
    <a className={`sf-pill ${chip.kind === 'waiting' ? 'waiting' : 'done'} sf-deploy-chip`} href={placeLink('deploy')} title={chip.kind === 'waiting' ? 'It waits for the next deploy to production. Open the Deploy page.' : 'The app checked it: the deploy put this change in production. Right after a deploy the servers may need some more minutes. Open the Deploy page.'}>
      {chip.text}
    </a>
  )
}
