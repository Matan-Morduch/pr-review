import { useState } from 'react'
import { closeDraft, draftId, draftText, writeDraft } from '../../lib/drafts'
import { setFlag } from '../../lib/settings'
import type { OrderRulesView, RulePart, RuleView } from '../../review/orderRules'
import { orderPrompt } from '../../review/prompts'
import { call, useResource } from '../shell/api'
import { Btn, Group, Label, Problem, Row, Sheet, Switch } from '../ui/kit'
import type { SharedSettings } from './model'
import { TAG_WORD } from '../review/steps'
import { OrderTry } from './OrderTry'
import { FormSheet } from './parts'
import './orderRules.css'

const NAMES: Record<RulePart, string> = {
  rules: 'Rules',
  typesFirst: 'Extra rule: approve types last',
}
const draftOf = (part: RulePart) => draftId('order-rules', part)

const saved = (at: string | null) =>
  at
    ? new Date(at).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : ''

const Changed = ({ part, view, reload }: { part: RulePart; view: RuleView; reload: () => Promise<void> }) =>
  view.originalChanged ? (
    <div className="sf-card sf-order-rules-notice" role="status">
      <span>
        <b>The original {part === 'rules' ? 'rules' : 'extra rule'} changed</b> after you saved your version. Open it to compare, or keep yours.
      </span>
      <Btn onClick={() => call('/order-rules/keep', { part }).then(reload)} busyText="Saving…">
        Keep mine
      </Btn>
    </div>
  ) : null

const Editor = ({ part, view, typesFirst, reload, onClose }: { part: RulePart; view: RuleView; typesFirst: boolean; reload: () => Promise<void>; onClose: () => void }) => {
  const id = draftOf(part)
  const [text, setText] = useState(() => draftText(id) ?? view.text)
  const type = (next: string) => {
    setText(next)
    writeDraft(id, next)
  }
  const close = () => {
    closeDraft(id)
    onClose()
  }
  const save = async () => {
    await call('/order-rules', { part, text }, 'PUT')
    closeDraft(id)
    await reload()
  }
  return (
    <FormSheet title={NAMES[part]} wide canSave={text.trim() !== '' && text !== view.text} onSave={save} onClose={close}>
      <p className="sf-muted">{view.mine ? `Your version, saved ${saved(view.at)}.` : 'The original. You have not changed it.'} An update of the app never changes your version. Claude uses it from the next review it prepares.</p>
      {view.originalChanged && <p className="sf-order-rules-warn">The original changed after you saved your version. Read it below.</p>}
      <textarea className="sf-order-rules-text" aria-label={NAMES[part]} spellCheck={false} value={text} onChange={(event) => type(event.target.value)} />
      <div className="sf-line">
        <Btn look="ghost" disabled={text === view.original} onClick={() => type(view.original)}>
          Back to the original
        </Btn>
      </div>
      <OrderTry part={part} text={text} typesFirst={typesFirst} />
      {view.mine && (
        <details className="sf-order-rules-original">
          <summary>Read the original</summary>
          <pre>{view.original}</pre>
        </details>
      )}
    </FormSheet>
  )
}

const Corrections = ({ view, reload, onClose }: { view: OrderRulesView; reload: () => Promise<void>; onClose: () => void }) => (
  <Sheet title="Steps you said have logic" wide onClose={onClose} actions={<Btn onClick={onClose}>Close</Btn>}>
    <p className="sf-muted">When you say that a step has logic, the app adds that to the rules, so Claude marks such steps the same way next time. The newest 10 are added.</p>
    <ul className="sf-order-rules-corrections">
      {view.corrections.map((one) => (
        <li key={one.key}>
          <div>
            <span>{one.title}</span>
            <span className="sf-muted sf-small">
              {one.path} · Claude said “{TAG_WORD[one.was]}” · {one.used ? 'added to the rules' : 'left out'}
            </span>
          </div>
          <Btn
            look="ghost"
            onClick={() =>
              call('/order-rules/correction', {
                key: one.key,
                use: !one.used,
              }).then(reload)
            }
            busyText="Saving…"
          >
            {one.used ? 'Leave out' : 'Add again'}
          </Btn>
        </li>
      ))}
    </ul>
  </Sheet>
)

const SAMPLE = {
  repo: 'owner/repo',
  number: 123,
  title: 'The title of the pull request',
  baseRef: 'main',
  headRef: 'the-branch',
  headSha: 'abc1234',
  worktree: '/path/of/the/checkout',
}

const Added = ({ typesFirst, onClose }: { typesFirst: boolean; onClose: () => void }) => (
  <Sheet title="Added by the app every time" wide onClose={onClose} actions={<Btn onClick={onClose}>Close</Btn>}>
    <p className="sf-muted">The app writes this around the rules each time Claude prepares a review. It fills in the pull request and the changed lines. The last part, how Claude must answer, cannot be changed: the app needs it to read the answer.</p>
    <pre className="sf-order-rules-added">{orderPrompt(SAMPLE, [{ path: 'path/of/a/changed/file.ts', ranges: [[10, 42]] }], 1, '… the rules …', typesFirst ? '… the extra rule …' : null)}</pre>
  </Sheet>
)

type Open = RulePart | 'corrections' | 'added' | null

// Settings › Review: what Claude is told when it orders a review, with the owner's own version of the rules.
export const OrderRules = ({ values }: { values: SharedSettings }) => {
  const loaded = useResource<OrderRulesView>('/order-rules', 60_000)
  const [open, setOpen] = useState<Open>(null)
  const view = loaded.data
  const detail = (part: RulePart, fallback: string) => {
    if (!view) return loaded.error ?? 'Reading…'
    const unsaved = draftText(draftOf(part)) !== null ? ' Changes not saved yet.' : ''
    return (view[part].mine ? `Your version, saved ${saved(view[part].at)}.` : fallback) + unsaved
  }
  const used = view?.corrections.filter((one) => one.used).length ?? 0
  return (
    <>
      <Label>How Claude prepares a review</Label>
      {view && <Changed part="rules" view={view.rules} reload={loaded.reload} />}
      {view && values.typesFirst && <Changed part="typesFirst" view={view.typesFirst} reload={loaded.reload} />}
      <Group>
        <Row
          title="Rules"
          detail={detail('rules', 'The original. You have not changed it.')}
          actions={
            <Btn look="ghost" disabled={!view} onClick={() => setOpen('rules')}>
              See and edit
            </Btn>
          }
        />
        <Row
          title="Extra rule: approve types last"
          detail={detail('typesFirst', 'Added to the rules while this is on. Steps that only change types come last.')}
          actions={
            <>
              <Btn look="ghost" disabled={!view} onClick={() => setOpen('typesFirst')} aria-label="See and edit the extra rule">
                See and edit
              </Btn>
              <Switch on={values.typesFirst} label="Approve types last" onChange={(on) => setFlag('typesFirst', on)} />
            </>
          }
        />
        {view && view.corrections.length > 0 && (
          <Row
            title="Steps you said have logic"
            detail={`${used} step${used === 1 ? '' : 's'} you said have logic. The app adds them to the rules.`}
            actions={
              <Btn look="ghost" onClick={() => setOpen('corrections')} aria-label="See the steps you said have logic">
                See
              </Btn>
            }
          />
        )}
        <Row
          title="Added by the app every time"
          detail="The pull request, its changed lines, and how Claude must answer"
          actions={
            <Btn look="ghost" onClick={() => setOpen('added')} aria-label="See what the app adds">
              See
            </Btn>
          }
        />
      </Group>
      {loaded.error && !view && <Problem>{loaded.error}</Problem>}
      {view && (open === 'rules' || open === 'typesFirst') && <Editor part={open} view={view[open]} typesFirst={values.typesFirst} reload={loaded.reload} onClose={() => setOpen(null)} />}
      {view && open === 'corrections' && <Corrections view={view} reload={loaded.reload} onClose={() => setOpen(null)} />}
      {open === 'added' && <Added typesFirst={values.typesFirst} onClose={() => setOpen(null)} />}
    </>
  )
}
