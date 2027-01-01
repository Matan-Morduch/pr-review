import { useCallback, useEffect, useRef, useState } from 'react'
import { NOT_STARTED, type SignInKind, type SignInView } from '../../lib/signIn'
import { copyText } from '../../lib/copyText'
import { useTopic } from '../../lib/stream/useTopic'
import { call } from '../shell/api'
import { Btn, LinkBtn, Loading, Problem, Sheet, showToast } from '../ui/kit'
import './signIn.css'

const WHO: Record<SignInKind, string> = { github: 'GitHub', gcloud: 'Google', claude: 'Claude' }
const ASK_AGAIN_MS = 3000

interface Props {
  kind: SignInKind
  // The id of the machine, and the name you see.
  machine: string
  machineName: string
  onDone: () => unknown
  onClose: () => void
}

const TypedCode = ({ code }: { code: string }) => {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await copyText(code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }
  return (
    <span className="si-code">
      <code>{code}</code>
      <Btn onClick={copy}>{copied ? 'Copied' : 'Copy'}</Btn>
    </span>
  )
}

// The app runs the sign-in on that machine and shows here what it asks. What you paste goes to that program and is kept nowhere.
export const SignInSheet = ({ kind, machine, machineName, onDone, onClose }: Props) => {
  const [view, setView] = useState<SignInView>({ ...NOT_STARTED, state: 'starting' })
  const [pasted, setPasted] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const isSeen = useRef(false)
  const tried = useCallback(async (work: () => Promise<SignInView>) => {
    setProblem(null)
    try {
      setView(await work())
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }, [])
  const start = useCallback(() => {
    setPasted('')
    return tried(() => call<SignInView>('/sign-in', { machine, kind }))
  }, [tried, machine, kind])
  useEffect(() => void start(), [start])
  const read = useCallback(() => tried(() => call<SignInView>(`/sign-in?machine=${encodeURIComponent(machine)}&kind=${kind}`)), [tried, machine, kind])
  useTopic(['sign-in'], read, { downMs: ASK_AGAIN_MS })
  useEffect(() => {
    if (view.state !== 'done' || isSeen.current) return
    isSeen.current = true
    showToast(`Signed in to ${WHO[kind]} on ${machineName}.`)
    onClose()
    void onDone()
  }, [view.state, kind, machineName, onClose, onDone])
  const close = () => {
    void call('/sign-in/stop', { machine, kind }).catch(() => undefined)
    onClose()
  }
  const send = async () => {
    const code = pasted
    setPasted('')
    await tried(() => call<SignInView>('/sign-in/code', { machine, kind, code }))
  }
  const isOver = view.state === 'failed' || view.state === 'none'
  return (
    <Sheet
      title={`Sign in to ${WHO[kind]} on ${machineName}`}
      onClose={close}
      actions={
        <>
          <Btn onClick={close}>Cancel</Btn>
          {isOver && (
            <Btn look="primary" busyText="Starting…" onClick={start}>
              Start again
            </Btn>
          )}
          {view.state === 'waiting' && view.takesCode && (
            <Btn look="primary" disabled={!pasted.trim()} busyText="Checking…" onClick={send}>
              Sign in
            </Btn>
          )}
        </>
      }
    >
      {view.state === 'starting' && !problem && <Loading>{`Asking ${WHO[kind]} for a sign-in…`}</Loading>}
      {view.state === 'checking' && <Loading>Checking the code…</Loading>}
      {view.state === 'waiting' && view.link && (
        <ol className="si-steps">
          {view.code && (
            <li>
              Copy this code: <TypedCode code={view.code} />
            </li>
          )}
          <li>
            Open {WHO[kind]} and sign in with your own account.{' '}
            <LinkBtn href={view.link} external>
              {`Open ${WHO[kind]}`}
            </LinkBtn>
          </li>
          {view.takesCode ? (
            <li>
              <label className="sf-field">
                <span>Paste the code it shows you</span>
                <input type="password" autoComplete="off" spellCheck={false} value={pasted} onChange={(event) => setPasted(event.target.value)} />
                <span className="sf-muted sf-small">It is used once and kept nowhere.</span>
              </label>
            </li>
          ) : (
            <li>Enter the code there and allow it. This page goes on by itself.</li>
          )}
        </ol>
      )}
      <Problem>{problem ?? view.problem}</Problem>
    </Sheet>
  )
}

export const SignInButton = ({ kind, machine, machineName, onDone, look }: Omit<Props, 'onClose'> & { look?: 'primary' }) => {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Btn look={look} onClick={() => setOpen(true)}>{`Sign in to ${WHO[kind]}`}</Btn>
      {open && <SignInSheet kind={kind} machine={machine} machineName={machineName} onDone={onDone} onClose={close} />}
    </>
  )
}
