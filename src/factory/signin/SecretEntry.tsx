import { type ReactNode, useState } from 'react'
import type { OwnSecret } from '../../lib/ownSecrets'
import { call } from '../shell/api'
import { Field, FormSheet } from '../settings/parts'
import { Btn } from '../ui/kit'

interface Props {
  kind: OwnSecret
  machine: string
  title: string
  label: string
  children?: ReactNode
  onSaved: () => unknown
}

// A secret you type for one machine. It goes straight into a file there and is never shown again, so it has no draft either.
export const SecretEntry = ({ kind, machine, title, label, children, onSaved }: Props) => {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const close = () => {
    setValue('')
    setOpen(false)
  }
  const save = async () => {
    await call('/own-secret', { kind, machine, value })
    void onSaved()
  }
  return (
    <>
      <Btn onClick={() => setOpen(true)}>Enter it…</Btn>
      {open && (
        <FormSheet title={title} canSave={value.trim() !== ''} onSave={save} onClose={close}>
          {children}
          <Field label={label} note={`Stored in a file on ${machine} that only you can open, and never shown again.`}>
            <input type="password" autoFocus autoComplete="off" spellCheck={false} value={value} onChange={(event) => setValue(event.target.value)} />
          </Field>
        </FormSheet>
      )}
    </>
  )
}
