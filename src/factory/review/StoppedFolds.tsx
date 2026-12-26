import { timeAgo } from '../../lib/time'
import { FOLD_LABEL, type FoldKind } from '../mechanical'
import { call, useResource } from '../shell/api'
import { Btn, Row, showToast } from '../ui/kit'
import type { StoppedFolds as Stopped } from './steps'

/** Kinds of folds you stopped, because one hid logic. */
export const StoppedFolds = () => {
  const { data, reload } = useResource<{ stopped: Stopped }>('/review-steps/folds')
  const turnOn = async (kind: FoldKind) => {
    try {
      await call(`/review-steps/folds?on=${kind}`, {})
      await reload()
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (Object.entries(data?.stopped ?? {}) as [FoldKind, NonNullable<Stopped[FoldKind]>][]).map(([kind, { at, pr, step }]) => (
    <Row
      key={kind}
      tone="stopped"
      title={`Folding a ${FOLD_LABEL[kind]} is stopped`}
      detail={`"${step}" in #${pr.split('#')[1]} changed logic · ${timeAgo(at)}`}
      actions={
        <Btn look="ghost" onClick={() => turnOn(kind)}>
          Turn on again
        </Btn>
      }
    />
  ))
}
