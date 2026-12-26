import { useState } from 'react'
import { fetchConfig, fetchDevtestMailbox, fetchQaCreators, type QaSettings, saveDevtestMailbox, saveLinearKey, saveQaCreators } from '../../api'
import { Btn, Group, Label, Loading, Pill, Row, showToast, Trouble } from '../ui/kit'
import { Field, FormSheet, saveOr, useLoaded } from './parts'
import { SlackAlerts } from './SlackAlerts'

const LinearSheet = ({ connected, onSaved, onClose }: { connected: boolean; onSaved: (on: boolean) => void; onClose: () => void }) => {
  const [key, setKey] = useState('')
  return (
    <FormSheet
      title="Linear key"
      saveText="Save key"
      canSave={key.trim() !== ''}
      onSave={async () => {
        const saved = await saveLinearKey(key)
        onSaved(saved.linear)
        showToast(`Connected to Linear as ${saved.name}.`)
      }}
      onClose={onClose}
    >
      <Field label="Personal API key" note="Linear → Settings → Security & access → Personal API keys. It is checked, stored on the server only, and never shown again.">
        <input type="password" autoFocus autoComplete="off" spellCheck={false} value={key} placeholder={connected ? 'Paste a new key to replace it' : 'Paste your key'} onChange={(event) => setKey(event.target.value)} />
      </Field>
    </FormSheet>
  )
}

const MailboxSheet = ({ saved, onSaved, onClose }: { saved: { user: string; saved: boolean }; onSaved: (view: { user: string; saved: boolean }) => void; onClose: () => void }) => {
  const [user, setUser] = useState(saved.user)
  const [password, setPassword] = useState('')
  return (
    <FormSheet title="Dev test mailbox" canSave={user.trim() !== '' && (saved.saved || password.trim() !== '')} onSave={async () => onSaved(await saveDevtestMailbox({ user, appPassword: password }))} onClose={onClose}>
      <Field label="Address">
        <input autoFocus autoComplete="off" spellCheck={false} value={user} onChange={(event) => setUser(event.target.value)} />
      </Field>
      <Field label="App password" note="The same as the CI secret GMAIL_APP_PASSWORD. It goes only to the test machine when a dev test starts, and is never shown again.">
        <input type="password" autoComplete="off" spellCheck={false} value={password} placeholder={saved.saved ? 'Leave empty to keep the saved one' : ''} onChange={(event) => setPassword(event.target.value)} />
      </Field>
    </FormSheet>
  )
}

const QaPeople = ({ qa, onSaved }: { qa: QaSettings; onSaved: (qa: QaSettings) => void }) => {
  const [search, setSearch] = useState('')
  const ids = qa.chosen.map((user) => user.id)
  const term = search.trim().toLowerCase()
  const found = term ? qa.users.filter((user) => !ids.includes(user.id) && user.name.toLowerCase().includes(term)).slice(0, 8) : []
  const save = (next: string[]) => saveOr(saveQaCreators(next).then(onSaved)).then((saved) => saved && setSearch(''))
  return (
    <div className="sf-card sf-people">
      <div className="sf-chips">
        {qa.chosen.map((user) => (
          <span className="sf-chip" key={user.id}>
            {user.name}{' '}
            <Btn look="ghost" className="sf-x" aria-label={`Remove ${user.name}`} onClick={() => save(ids.filter((id) => id !== user.id))}>
              ×
            </Btn>
          </span>
        ))}
        {qa.chosen.length === 0 && <span className="sf-muted">Nobody yet: every checked bug moves to Done.</span>}
      </div>
      <input aria-label="Find a Linear user" placeholder={qa.users.length > 0 ? 'Add a person: type a name' : 'Connect Linear to pick people'} disabled={qa.users.length === 0} value={search} spellCheck={false} onChange={(event) => setSearch(event.target.value)} />
      {found.length > 0 && (
        <div className="sf-chips">
          {found.map((user) => (
            <Btn key={user.id} onClick={() => save([...ids, user.id])}>
              + {user.name}
            </Btn>
          ))}
        </div>
      )}
    </div>
  )
}

const state = (known: boolean, on: boolean, yes: string, no: string) => (!known ? <Pill>checking…</Pill> : <Pill tone={on ? 'done' : undefined}>{on ? yes : no}</Pill>)

export const Integrations = () => {
  const linear = useLoaded(fetchConfig)
  const mailbox = useLoaded(fetchDevtestMailbox)
  const [round, setRound] = useState(0)
  const [open, setOpen] = useState<'linear' | 'mailbox' | null>(null)
  const connected = linear.data?.linear === true
  const saved = mailbox.data?.saved === true
  return (
    <>
      <Label>Services</Label>
      <Group label="Services">
        <Row
          title="Linear"
          pill={state(linear.data !== null, connected, 'connected', 'not connected')}
          detail={linear.error ?? 'Reads your tickets, sub-tickets and their PRs, and moves the tickets you let it move'}
          actions={
            <>
              {connected && (
                <Btn look="ghost" onClick={() => saveOr(saveLinearKey('').then(({ linear: on }) => linear.setData({ linear: on })))} aria-label="Remove the Linear key">
                  Remove
                </Btn>
              )}
              <Btn onClick={() => setOpen('linear')} aria-label={connected ? 'Change the Linear key' : 'Connect Linear'}>
                {connected ? 'Change' : 'Connect'}
              </Btn>
            </>
          }
        />
        <Row
          title="Dev test mailbox"
          pill={state(mailbox.data !== null, saved, 'saved', 'not set')}
          detail={mailbox.error ?? (saved ? `${mailbox.data?.user} · dev tests read their sign-in codes there` : 'Dev tests read their sign-in codes there. Without it they need a CI run.')}
          actions={
            <>
              {saved && (
                <Btn look="ghost" onClick={() => saveOr(saveDevtestMailbox({ clear: true }).then(mailbox.setData))} aria-label="Remove the dev test mailbox">
                  Remove
                </Btn>
              )}
              <Btn disabled={!mailbox.data} onClick={() => setOpen('mailbox')} aria-label={saved ? 'Change the dev test mailbox' : 'Set the dev test mailbox'}>
                {saved ? 'Change' : 'Set'}
              </Btn>
            </>
          }
        />
      </Group>
      <SlackAlerts />
      <Label>Automatic to QA</Label>
      <p className="sf-muted sf-small">When a check on demo passes, a bug opened by one of these people moves to Ready for QA. Every other bug moves to Done.</p>
      <QaLoader key={round} />
      {open === 'linear' && (
        <LinearSheet
          connected={connected}
          onSaved={(on) => {
            linear.setData({ linear: on })
            setRound(round + 1)
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'mailbox' && mailbox.data && <MailboxSheet saved={mailbox.data} onSaved={mailbox.setData} onClose={() => setOpen(null)} />}
    </>
  )
}

const QaLoader = () => {
  const qa = useLoaded(fetchQaCreators)
  return qa.data ? <QaPeople qa={qa.data} onSaved={qa.setData} /> : qa.error ? <Trouble error={qa.error} /> : <Loading>Reading the people from Linear…</Loading>
}
