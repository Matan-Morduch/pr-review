import { useState } from 'react'
import { fetchConfig, fetchProductionKey, type ProductionKey, saveLinearKey, saveProductionKey } from '../../api'
import { APP_ITSELF } from '../../lib/signIn'
import { useResource } from '../shell/api'
import { SignInButton } from '../signin/SignIn'
import { Btn, Group, Label, Pill, Row, showToast } from '../ui/kit'
import { Field, FormSheet, saveOr, useLoaded } from './parts'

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

const ProductionSheet = ({ onSaved, onClose }: { onSaved: (key: ProductionKey) => void; onClose: () => void }) => {
  const [key, setKey] = useState('')
  return (
    <FormSheet
      title="Production key"
      saveText="Save key"
      canSave={key.trim() !== ''}
      onSave={async () => {
        const saved = await saveProductionKey(key)
        onSaved(saved)
        showToast(`Saved the key of ${saved.email}.`)
      }}
      onClose={onClose}
    >
      <ol>
        <li>Sign in to production Backoffice in Chrome.</li>
        <li>Press F12, open Application, then Cookies, and pick the Backoffice address.</li>
        <li>Copy the value of BoAuthToken and paste it here.</li>
      </ol>
      <Field label="Backoffice key" note="It is checked with one read, stored in a file on the server that only you can open, and never shown again.">
        <input type="password" autoFocus autoComplete="off" spellCheck={false} value={key} placeholder="Paste your key" onChange={(event) => setKey(event.target.value)} />
      </Field>
      <p className="sf-muted">This key can change production as you. The app uses it only to read flags and to open the one you confirm. But a program that runs as you on that computer could read the file. Remove the key when you do not need it.</p>
    </FormSheet>
  )
}

const keyDetail = (key: ProductionKey | null) => (key?.saved ? [key.email, key.until && `${key.expired ? 'ended' : 'works until'} ${new Date(key.until).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(' · ') : 'Lets “Open in production…” on a feature open its flag. Without it, everything else works')

const state = (known: boolean, on: boolean, yes: string, no: string) => (!known ? <Pill>checking…</Pill> : <Pill tone={on ? 'done' : undefined}>{on ? yes : no}</Pill>)

export const Integrations = () => {
  const github = useResource<{ signedIn: boolean }>('/sign-in/github')
  const linear = useLoaded(fetchConfig)
  const production = useLoaded(fetchProductionKey)
  const [open, setOpen] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const hasKey = production.data?.saved === true
  const connected = linear.data?.linear === true
  return (
    <>
      <Label>GitHub</Label>
      <Group label="GitHub">
        <Row
          title="GitHub"
          pill={state(github.data !== null, github.data?.signedIn === true, 'signed in', 'not signed in')}
          detail={github.error ?? 'Reads your pull requests and sends your reviews, from the computer the app runs on'}
          actions={github.data?.signedIn === false && <SignInButton kind="github" machine={APP_ITSELF} machineName="the computer the app runs on" onDone={github.reload} />}
        />
      </Group>
      <Label>Linear</Label>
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
              <Btn onClick={() => setOpen(true)} aria-label={connected ? 'Change the Linear key' : 'Connect Linear'}>
                {connected ? 'Change' : 'Connect'}
              </Btn>
            </>
          }
        />
      </Group>
      <Label>Production</Label>
      <Group label="Production">
        <Row
          title="Production key"
          pill={production.data?.expired ? <Pill tone="stopped">ended</Pill> : state(production.data !== null, hasKey, 'saved', 'not saved')}
          detail={production.error ?? keyDetail(production.data)}
          actions={
            <>
              {hasKey && (
                <Btn look="ghost" onClick={() => saveOr(saveProductionKey('').then(production.setData))} aria-label="Remove the production key">
                  Remove
                </Btn>
              )}
              <Btn onClick={() => setKeyOpen(true)} aria-label={hasKey ? 'Change the production key' : 'Add the production key'}>
                {hasKey ? 'Change' : 'Add'}
              </Btn>
            </>
          }
        />
      </Group>
      {keyOpen && <ProductionSheet onSaved={production.setData} onClose={() => setKeyOpen(false)} />}
      {open && (
        <LinearSheet
          connected={connected}
          onSaved={(on) => linear.setData({ linear: on })}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
