import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Btn, Problem, Sheet, showToast } from '../ui/kit'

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
  const form = useRef<HTMLFormElement>(null)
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
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!canSave} onClick={save} busyText="Saving…">
            {saveText}
          </Btn>
        </>
      }
    >
      <form
        ref={form}
        className="sf-form"
        onSubmit={(event) => {
          event.preventDefault()
          form.current?.closest('.sf-sheet')?.querySelector<HTMLButtonElement>('.sf-sheet-actions .primary')?.click()
        }}
      >
        {children}
        <button type="submit" hidden />
      </form>
      <Problem>{problem}</Problem>
    </Sheet>
  )
}

export const requireSaved = async (work: Promise<boolean>) => {
  if (!(await work)) throw new Error('The server did not save it. Try again.')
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
