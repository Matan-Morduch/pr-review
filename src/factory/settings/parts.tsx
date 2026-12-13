import { type ReactNode, useEffect, useRef, useState } from 'react'
import { changeShared } from '../../lib/settings'
import { quietText, type QuietHours } from '../quietHours'
import { Btn, Row, Sheet, showToast, Switch } from '../ui/kit'
import type { SharedSettings } from './model'

export const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

// Every change on this page saves at once, so a failure must say so where you look.
export const saveOr = async (work: Promise<unknown>): Promise<boolean> => {
  try {
    await work
    return true
  } catch (failure) {
    showToast(`Not saved: ${messageOf(failure)}`)
    return false
  }
}

export const Field = ({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) => (
  <label className="sf-field">
    <span>{label}</span>
    {children}
    {note && <span className="sf-muted sf-small">{note}</span>}
  </label>
)

export const FormSheet = ({ title, saveText = 'Save', canSave = true, onSave, onClose, wide, children }: { title: string; wide?: boolean; saveText?: string; canSave?: boolean; onSave: () => Promise<unknown>; onClose: () => void; children: ReactNode }) => {
  const [problem, setProblem] = useState<string | null>(null)
  const button = useRef<HTMLDivElement>(null)
  const save = async () => {
    setProblem(null)
    try {
      await onSave()
      onClose()
    } catch (failure) {
      setProblem(messageOf(failure))
    }
  }
  return (
    <Sheet
      title={title}
      wide={wide}
      onClose={onClose}
      actions={
        <div ref={button} className="sf-right">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!canSave} onClick={save} busyText="Saving…">
            {saveText}
          </Btn>
        </div>
      }
    >
      <form
        className="sf-form"
        onSubmit={(event) => {
          event.preventDefault()
          button.current?.querySelector<HTMLButtonElement>('.primary')?.click()
        }}
      >
        {children}
        <button type="submit" hidden />
      </form>
      {problem && (
        <div className="sf-problem" role="alert">
          ■ {problem}
        </div>
      )}
    </Sheet>
  )
}

export const requireSaved = async (work: Promise<boolean>) => {
  if (!(await work)) throw new Error('The server did not save it. Try again.')
}

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

const QuietSheet = ({ hours, onClose }: { hours: QuietHours; onClose: () => void }) => {
  const [draft, setDraft] = useState(hours)
  const zone = deviceZone()
  return (
    <FormSheet title="Quiet hours" canSave={draft.from !== '' && draft.to !== ''} onSave={() => requireSaved(changeShared((values) => ({ ...values, quietHours: draft })))} onClose={onClose}>
      <div className="sf-line">
        <span>Quiet hours</span>
        <Switch on={draft.on} label="Quiet hours" onChange={(on) => setDraft({ ...draft, on })} />
      </div>
      <div className="sf-two">
        <Field label="From">
          <input type="time" value={draft.from} disabled={!draft.on} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
        </Field>
        <Field label="To">
          <input type="time" value={draft.to} disabled={!draft.on} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
        </Field>
      </div>
      <div className="sf-line sf-muted">
        <span>Times are in {draft.zone}.</span>
        {zone !== draft.zone && (
          <Btn look="ghost" onClick={() => setDraft({ ...draft, zone })}>
            Use {zone}
          </Btn>
        )}
      </div>
    </FormSheet>
  )
}

export const QuietRow = ({ values }: { values: SharedSettings }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Row title="Quiet hours" detail={`${quietText(values.quietHours)} · everything still lands in the Activity log`} actions={<Btn onClick={() => setOpen(true)}>Change</Btn>} />
      {open && <QuietSheet hours={values.quietHours} onClose={() => setOpen(false)} />}
    </>
  )
}

export const useLoaded = <T,>(load: () => Promise<T>) => {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let here = true
    load().then(
      (answer) => here && setData(answer),
      (failure: unknown) => here && setError(messageOf(failure)),
    )
    return () => {
      here = false
    }
  }, [load])
  return { data, setData, error }
}
