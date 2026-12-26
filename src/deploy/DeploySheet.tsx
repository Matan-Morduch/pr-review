import { useState } from 'react'
import { call } from '../factory/shell/api'
import { Btn, Problem, Sheet } from '../factory/ui/kit'
import { DEFAULT_MESSAGE, type DeployView, sinceText } from './deployState'

const MESSAGE_KEY = 'pr-review.deploy-message'
const CONFIRM_WORD = 'deploy'

const savedMessage = () => window.localStorage.getItem(MESSAGE_KEY) || DEFAULT_MESSAGE

// The exact commits that will go out, and three things to do on purpose before they do: read, keep or change the message, type deploy.
// The typed word and --force are never kept: each deploy asks for them again.
export const DeploySheet = ({ view, onClose, reload }: { view: DeployView; onClose: () => void; reload: () => Promise<void> }) => {
  const [message, setMessage] = useState(savedMessage)
  const [force, setForce] = useState(false)
  const [typed, setTyped] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const list = force ? view.forceList : view.list
  const forceIsOld = force && (!view.forceList || (view.list !== null && Date.parse(view.forceList.at) < Date.parse(view.list.at)))
  const commits = list?.outcome === 'pending' && !forceIsOld ? list.commits : []
  const frozen = view.freeze?.on === true
  const ready = typed.trim() === CONFIRM_WORD && commits.length > 0 && !frozen && !view.running
  const keepMessage = (next: string) => {
    setMessage(next)
    window.localStorage.setItem(MESSAGE_KEY, next)
  }
  const loadForceList = async () => {
    setFailure(null)
    await call('/deploy/refresh', { force: true })
    await reload()
  }
  const deploy = async () => {
    setFailure(null)
    try {
      await call('/deploy/run', { confirm: typed.trim(), message, force, commits: commits.map((commit) => commit.sha) })
      window.localStorage.removeItem(MESSAGE_KEY)
      await reload()
      onClose()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <Sheet
      title="Deploy to production"
      wide
      onClose={onClose}
      focusField={false}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="danger" disabled={!ready} onClick={deploy} busyText="Starting the deploy…">
            {commits.length === 1 ? 'Deploy 1 commit' : `Deploy ${commits.length} commits`}
          </Btn>
        </>
      }
    >
      <div className="sf-deploy-banner freeze" role="alert">
        This deploys to production and posts to #production-updates.
      </div>
      {frozen && <Problem>Deploy freeze is on. Nobody can deploy to production until the freeze ends.</Problem>}
      <label className="sf-field">
        <span>Message</span>
        <input value={message} maxLength={200} onChange={(event) => keepMessage(event.target.value)} aria-label="Deploy message" />
      </label>
      <label className="sf-deploy-force">
        <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} />
        <span>
          <b>Also deploy commits that did not pass the end-to-end tests</b> (--force). Only when you know why they failed and that it is safe.
        </span>
      </label>
      {force && forceIsOld && (
        <div className="sf-deploy-force-load">
          <span className="sf-muted">The list can be longer now. Load it first and read it. Only the commits on that list go out.</span>
          <Btn onClick={loadForceList} disabled={view.running !== null} busyText="Starting…">
            Load the longer list
          </Btn>
        </div>
      )}
      {list && !forceIsOld && (
        <>
          <p className="sf-muted">
            {commits.length === 0 ? 'Nothing to deploy in this list.' : `${commits.length === 1 ? 'This commit goes' : `These ${commits.length} commits go`} out. List from ${sinceText(list.at, new Date())}. The app checks the list once more right before the deploy, and stops if it changed.`}
          </p>
          <ol className="sf-deploy-exact" aria-label="Commits that will deploy">
            {commits.map((commit) => (
              <li key={commit.sha}>
                <code>{commit.sha}</code> {commit.title} <span className="sf-muted">· {commit.author}</span>
                {commit.yours && <span className="sf-pill you">Yours</span>}
              </li>
            ))}
          </ol>
        </>
      )}
      <label className="sf-field">
        <span>Type {CONFIRM_WORD} to confirm</span>
        <input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={CONFIRM_WORD} autoComplete="off" spellCheck={false} aria-label={`Type ${CONFIRM_WORD} to confirm`} />
      </label>
      {failure && <Problem>{failure}</Problem>}
    </Sheet>
  )
}
