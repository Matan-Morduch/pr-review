import { useLayoutEffect, useRef } from 'react'
import type { PrActionId, PrState, PrStateAction, StateShape } from '../../factory/prState'
import { Btn, Mark, Menu, type Tone } from '../../factory/ui/kit'
import './pr.css'
import './phone.css'
import './tabs.css'
import { Caret } from '../../factory/ui/Caret'

const TONE: Record<StateShape, Tone> = { 'needs-you': 'you', moving: 'moving', stopped: 'stopped', done: 'done', waiting: 'waiting' }

interface Props {
  state: PrState
  onAction: (id: PrActionId) => unknown
  disabled?: boolean
}

const SplitButton = ({ action, menu, onAction, disabled }: { action: PrStateAction; menu: PrStateAction[]; onAction: Props['onAction']; disabled?: boolean }) => (
  <span className="pr-split">
    <Btn look="primary" onClick={() => onAction(action.id)} disabled={disabled} title={action.hint}>
      {action.label}
    </Btn>
    <Menu label="Other ways to approve" trigger={<Caret />}>
      {[action, ...menu].map((choice, at) => (
        <button key={choice.id} type="button" onClick={() => void onAction(choice.id)}>
          <span aria-hidden="true">{at === 0 ? '✓ ' : '   '}</span>
          {choice.label}
          {choice.hint && <span className="sf-muted"> · {choice.hint}</span>}
        </button>
      ))}
    </Menu>
  </span>
)

// On a phone the bar covers the bottom of the screen, so the page must know how tall its words make it (see phone.css).
const useOwnHeight = () => {
  const box = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const bar = box.current
    if (!bar) return
    const watch = new ResizeObserver(() => document.documentElement.style.setProperty('--pr-state-height', `${bar.offsetHeight}px`))
    watch.observe(bar)
    return () => watch.disconnect()
  }, [])
  return box
}

export const StateBar = ({ state, onAction, disabled }: Props) => {
  const box = useOwnHeight()
  return (
    <section ref={box} className="sf pr-state" aria-label="State of this PR" data-state={state.id} data-primary={state.primary?.id}>
      <Mark tone={TONE[state.shape]} />
      <div className="pr-state-words">
        <b>{state.label}</b>{' '}
        <span className="pr-state-sub" title={[state.sub, ...state.notes].filter(Boolean).join(' · ')}>
          {state.sub}
          {state.notes.length > 0 && <span> · {state.notes.join(' · ')}</span>}
        </span>
      </div>
      <div className="sf-right">
        {state.side.map((action) => (
          <Btn key={action.id} look={action.id === 'reorder' ? 'ghost' : 'plain'} onClick={() => onAction(action.id)} title={action.hint} disabled={disabled}>
            {action.label}
          </Btn>
        ))}
        {state.primary?.menu ? (
          <SplitButton action={state.primary} menu={state.primary.menu} onAction={onAction} disabled={disabled} />
        ) : (
          state.primary && (
            <Btn key={state.primary.id} look="primary" onClick={() => onAction(state.primary!.id)} title={state.primary.hint} disabled={disabled}>
              {state.primary.label}
            </Btn>
          )
        )}
      </div>
    </section>
  )
}
