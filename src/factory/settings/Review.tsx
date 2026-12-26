import { StoppedFolds } from '../review/StoppedFolds'
import { useState } from 'react'
import { fetchSkipReview, saveSkipReview, type SkipReviewSettings } from '../../api'
import { changeShared } from '../../lib/settings'
import { type NeverFoldRule, START_REVIEW } from '../reviewSettings'
import { Btn, Group, Label, Row, Switch } from '../ui/kit'
import type { SharedSettings } from './model'
import { OrderRules } from './OrderRules'
import { FormSheet, requireSaved, saveOr, useLoaded } from './parts'

type Draft = { name: string; paths: string }[]
const draftOf = (rules: NeverFoldRule[]): Draft => rules.map(({ name, paths }) => ({ name, paths: paths.join(', ') }))
const rulesOf = (draft: Draft): NeverFoldRule[] => draft.map(({ name, paths }) => ({ name: name.trim(), paths: paths.split(',').map((path) => path.trim()).filter(Boolean) }))

const NeverFold = ({ rules, onClose }: { rules: NeverFoldRule[]; onClose: () => void }) => {
  const [draft, setDraft] = useState(() => draftOf(rules))
  const set = (position: number, change: Partial<Draft[number]>) => setDraft(draft.map((rule, at) => (at === position ? { ...rule, ...change } : rule)))
  const filled = rulesOf(draft).filter(({ name, paths }) => name !== '' || paths.length > 0)
  return (
    <FormSheet
      title="Files that always stay open"
      wide
      canSave={filled.every(({ name, paths }) => name !== '' && paths.length > 0)}
      onSave={() => requireSaved(changeShared((values) => ({ ...values, review: { ...values.review, neverFold: filled } })))}
      onClose={onClose}
    >
      <p className="sf-muted">Code here is always open in a review, whatever Claude calls it. A word matches folders and files that have it in their name. Use / or * for a path, like services/pay/** or *.sql.</p>
      {draft.map((rule, at) => (
        <div className="sf-rule" key={at}>
          <input aria-label="Name" placeholder="Name" value={rule.name} onChange={(event) => set(at, { name: event.target.value })} />
          <input aria-label={`Paths of ${rule.name || 'the new rule'}`} placeholder="Words or paths, with commas between" spellCheck={false} value={rule.paths} onChange={(event) => set(at, { paths: event.target.value })} />
          <Btn look="ghost" aria-label={`Remove ${rule.name || 'the new rule'}`} onClick={() => setDraft(draft.filter((_, position) => position !== at))}>
            Remove
          </Btn>
        </div>
      ))}
      <div className="sf-line">
        <Btn onClick={() => setDraft([...draft, { name: '', paths: '' }])}>
          Add a path
        </Btn>
        <Btn look="ghost" onClick={() => setDraft(draftOf(START_REVIEW.neverFold))}>
          Back to the first list
        </Btn>
      </div>
    </FormSheet>
  )
}

const SKIP: { key: keyof SkipReviewSettings; title: string; on: string; off: string }[] = [
  { key: 'imports', title: 'Imports', on: 'On: changed import lines are marked viewed when a PR opens, and no step shows them', off: 'Off: you read import lines. Lines already marked viewed stay so.' },
  { key: 'builders', title: 'Files that build test data', on: 'On: files that only build test data (*_builder.go, *-builder.ts, files in a builder folder) are marked viewed when a PR opens', off: 'Off: you read files that only build test data (*_builder.go, *-builder.ts)' },
]

export const Review = ({ values }: { values: SharedSettings }) => {
  const [editing, setEditing] = useState(false)
  const skip = useLoaded(fetchSkipReview)
  const setSkip = (key: keyof SkipReviewSettings, on: boolean) => skip.data && saveOr(saveSkipReview({ ...skip.data, [key]: on }).then(skip.setData))
  return (
    <>
      <Label>What folds away in a review</Label>
      <Group>
        <Row
          title="Fold steps where no logic changed"
          detail="Only a new name, moved code, or generated code that comes out the same"
          actions={<Switch on={values.review.foldProven} label="Fold steps where no logic changed" onChange={(foldProven) => changeShared((before) => ({ ...before, review: { ...before.review, foldProven } }))} />}
        />
        <StoppedFolds />
        <Row
          title="Always open"
          detail={values.review.neverFold.map((rule) => rule.name).join(', ') || 'Nothing: every step where no logic changed folds'}
          actions={
            <Btn look="ghost" onClick={() => setEditing(true)} aria-label="Change the files that always stay open">
              Change
            </Btn>
          }
        />
      </Group>
      <Label>What you do not have to read</Label>
      <Group>
        {SKIP.map((rule) => {
          const on = skip.data?.[rule.key] === true
          return (
            <Row
              key={rule.key}
              title={rule.title}
              detail={skip.error ?? (skip.data ? (on ? rule.on : rule.off) : 'Reading…')}
              actions={
                <Btn look="ghost" disabled={!skip.data} onClick={() => setSkip(rule.key, !on)} aria-label={`${on ? 'Turn off' : 'Turn on'}: ${rule.title}`}>
                  {on ? 'Turn off' : 'Turn on'}
                </Btn>
              }
            />
          )
        })}
      </Group>
      <OrderRules values={values} />
      {editing && <NeverFold rules={values.review.neverFold} onClose={() => setEditing(false)} />}
    </>
  )
}
