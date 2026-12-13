import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { createGate, runGated } from '../lib/actionGate'
import './actionButton.css'

export const useAction = () => {
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  const gate = useRef<ReturnType<typeof createGate> | null>(null)
  gate.current ??= createGate((next) => {
    if (mounted.current) setBusy(next)
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const run = useCallback((action: () => unknown) => runGated(gate.current!, action), [])
  return { busy, run }
}

type BusyProps = ButtonHTMLAttributes<HTMLButtonElement> & { busy: boolean; busyText?: ReactNode }

export const BusyButton = ({ busy, busyText, className, children, type = 'button', ...rest }: BusyProps) => (
  <button {...rest} type={type} className={busy ? `${className ?? ''} is-busy`.trim() : className} aria-busy={busy}>
    {busy && <span className="action-spinner" aria-hidden="true" />}
    {busy && busyText !== undefined ? busyText : children}
  </button>
)

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  onClick: (event: MouseEvent<HTMLButtonElement>) => unknown
  busyText?: ReactNode
}

export const ActionButton = ({ onClick, ...rest }: Props) => {
  const { busy, run } = useAction()
  return <BusyButton {...rest} busy={busy} onClick={(event) => void run(() => onClick(event))} />
}
