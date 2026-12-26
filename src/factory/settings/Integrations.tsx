import { useState } from 'react'
import { fetchConfig, saveLinearKey } from '../../api'
import { Btn, Group, Label, Pill, Row, showToast } from '../ui/kit'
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

const state = (known: boolean, on: boolean, yes: string, no: string) => (!known ? <Pill>checking…</Pill> : <Pill tone={on ? 'done' : undefined}>{on ? yes : no}</Pill>)

export const Integrations = () => {
  const linear = useLoaded(fetchConfig)
  const [open, setOpen] = useState(false)
  const connected = linear.data?.linear === true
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
              <Btn onClick={() => setOpen(true)} aria-label={connected ? 'Change the Linear key' : 'Connect Linear'}>
                {connected ? 'Change' : 'Connect'}
              </Btn>
            </>
          }
        />
      </Group>
      <SlackAlerts />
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
