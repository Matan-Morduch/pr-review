import { useCallback, useEffect, useState } from 'react'
import { call } from '../factory/shell/api'
import { openNew } from '../factory/new/openNew'
import { placeLink } from '../factory/shell/routes'
import { Field } from '../factory/settings/parts'
import { SecretEntry } from '../factory/signin/SecretEntry'
import { Btn, LinkBtn, Mark, Problem, Title } from '../factory/ui/kit'
import { DEPLOYMENT_REPO, draftFrom, type SetupCheck, type SetupRepair, type SetupDraft, type SetupLook } from './setupChecks'
import type { DeployView } from './deployState'

const DRAFT_KEY = 'pr-review.deploy-setup'

const readDraft = (): SetupDraft | null => {
  try {
    return draftFrom(JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? 'null'))
  } catch {
    return null
  }
}
const writeDraft = (draft: SetupDraft | null) => {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    else window.localStorage.removeItem(DRAFT_KEY)
  } catch {
    // A browser without storage only loses the half-made choice on reload.
  }
}

type Found = { at: string; look: SetupLook | null; error: string | null }

// The machine is asked what it has every time another machine is chosen.
const useLook = (machine: string) => {
  const [found, setFound] = useState<Found>({
    at: '',
    look: null,
    error: null,
  })
  const ask = useCallback(async () => {
    if (!machine) return
    setFound({ at: machine, look: null, error: null })
    try {
      const look = await call<SetupLook>(`/deploy/setup/look?machine=${encodeURIComponent(machine)}`)
      setFound({ at: machine, look, error: null })
    } catch (failure) {
      setFound({
        at: machine,
        look: null,
        error: failure instanceof Error ? failure.message : String(failure),
      })
    }
  }, [machine])
  useEffect(() => void ask(), [ask])
  return {
    found: found.at === machine ? found : { at: machine, look: null, error: null },
    ask,
    setFound,
  }
}

const Repo = ({ machine, path, setPath }: { machine: string; path: string; setPath: (path: string) => void }) => {
  const { found, ask, setFound } = useLook(machine)
  const look = found.look
  useEffect(() => {
    if (look && !path && look.folders[0]) setPath(look.folders[0])
  }, [look, path, setPath])
  const clone = async () => {
    const after = await call<SetupLook>('/deploy/setup/clone', { machine })
    setFound({ at: machine, look: after, error: null })
    if (look?.cloneTo) setPath(look.cloneTo)
  }
  return (
    <>
      {!look && !found.error && <p className="sf-muted">Looking on {machine}…</p>}
      {found.error && (
        <div className="sf-deploy-setup-line">
          <Problem>{found.error}</Problem>
          <Btn onClick={ask}>Look again</Btn>
        </div>
      )}
      {look && look.folders.length > 0 && (
        <div className="sf-deploy-setup-found" role="radiogroup" aria-label="Folders found">
          {look.folders.map((folder) => (
            <label key={folder} className="sf-deploy-setup-folder">
              <input type="radio" name="deploy-folder" checked={path === folder} onChange={() => setPath(folder)} />
              <code>{folder}</code>
            </label>
          ))}
        </div>
      )}
      {look && look.folders.length === 0 && (
        <div className="sf-deploy-setup-line">
          <span>It is not on {machine} yet.</span>
          {look.cloneTo ? (
            <Btn onClick={clone} busyText="Cloning…" title={`Copies ${DEPLOYMENT_REPO} from GitHub to this machine`}>
              Clone it
            </Btn>
          ) : (
            <span className="sf-muted">mono is not on {machine}. Copy it there first in Settings › Connections: anchor-deployment goes next to it.</span>
          )}
        </div>
      )}
      {look && look.folders.length === 0 && look.cloneTo && <p className="sf-muted sf-small">It goes to {look.cloneTo}, next to mono.</p>}
      <Field label="Folder" note="Or type the folder where it already is. mono must be next to it.">
        <input aria-label="anchor-deployment folder" spellCheck={false} value={path} placeholder="/home/you/anchor-deployment" onChange={(event) => setPath(event.target.value)} />
      </Field>
    </>
  )
}

const Checks = ({ checks, machine, checkAgain, repair }: { checks: SetupCheck[]; machine: string; checkAgain: () => unknown; repair: (kind: SetupRepair) => Promise<unknown> }) => (
  <ul className="sf-deploy-setup-checks" aria-label="What the check found">
    {checks.map((one) => (
      <li key={one.id}>
        <Mark tone={one.ok ? 'done' : 'stopped'} words={one.ok ? 'ok' : 'missing'} />
        <div>
          <span>
            {one.name} <span className="sf-muted">· {one.ok ? 'yes' : 'not yet'}</span>
          </span>
          {!one.ok && <p className="sf-deploy-setup-fix">{one.fix}</p>}
          {one.repair && (
            <Btn onClick={() => one.repair && repair(one.repair.kind)} busyText="Working…">
              {one.repair.label}
            </Btn>
          )}
          {one.secret && (
            <SecretEntry kind={one.secret} machine={machine} title={`Slack token for ${machine}`} label="Slack token" onSaved={checkAgain}>
              <p className="sf-muted">The bot token your team uses for deploys. It starts with xoxb-.</p>
            </SecretEntry>
          )}
          {one.task && <Btn onClick={() => openNew('task', { text: one.task })}>Let Claude look at it…</Btn>}
        </div>
      </li>
    ))}
  </ul>
)

// Until Deploy is set up the page is this setup; once set up it opens again from "Set up" on the Deploy page.
export const DeploySetup = ({ view, done }: { view: DeployView; done: () => Promise<void> }) => {
  const [draft, setDraft] = useState<SetupDraft>(
    () =>
      readDraft() ?? {
        machine: view.settings?.machine ?? view.machines[0] ?? '',
        path: view.settings?.path ?? '',
      },
  )
  const [checks, setChecks] = useState<SetupCheck[] | null>(null)
  const change = (next: SetupDraft) => {
    setDraft(next)
    setChecks(null)
    writeDraft(next)
  }
  const setPath = useCallback((path: string) => {
    setDraft((before) => {
      const next = { ...before, path }
      writeDraft(next)
      return next
    })
    setChecks(null)
  }, [])
  const check = async (more: { repair?: SetupRepair } = {}) => {
    const answer = await call<{ checks: SetupCheck[]; saved: boolean }>(`/deploy/setup/${more.repair ? 'repair' : 'check'}`, { machine: draft.machine, path: draft.path.trim(), ...more })
    setChecks(answer.checks)
    if (!answer.saved) return
    writeDraft(null)
    await done()
  }
  const machines = view.machines.includes(draft.machine) || !draft.machine ? view.machines : [draft.machine, ...view.machines]
  return (
    <div className="sf-page sf-deploy">
      <Title title="Deploy">{view.settings && <LinkBtn href={placeLink('deploy')}>Back to the list</LinkBtn>}</Title>
      <p className="sf-muted">See what is ready for production and deploy it from here. Set it up once.</p>
      <ol className="sf-deploy-setup">
        <li className="sf-card">
          <h2>1. Choose a machine</h2>
          <p className="sf-muted sf-small">Deploys run there. It needs GitHub and the Slack token of your team.</p>
          <select aria-label="Machine" value={draft.machine} onChange={(event) => change({ machine: event.target.value, path: '' })}>
            {machines.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </li>
        <li className="sf-card">
          <h2>2. Get the anchor-deployment folder</h2>
          {draft.machine ? <Repo key={draft.machine} machine={draft.machine} path={draft.path} setPath={setPath} /> : <p className="sf-muted">Choose a machine first.</p>}
        </li>
        <li className="sf-card">
          <h2>3. Check that it can deploy</h2>
          <p className="sf-muted sf-small">Looks at the GitHub login, the Slack token, the branch and the mono folder. It changes nothing.</p>
          <div className="sf-deploy-setup-line">
            <Btn look="primary" onClick={() => check()} disabled={!draft.machine || !draft.path.trim() || view.running !== null} busyText="Checking…">
              Check
            </Btn>
            {view.running && <span className="sf-muted">Something runs there now. Wait until it is done.</span>}
          </div>
          {checks && <Checks checks={checks} machine={draft.machine} checkAgain={() => check()} repair={(kind) => check({ repair: kind })} />}
        </li>
      </ol>
    </div>
  )
}
