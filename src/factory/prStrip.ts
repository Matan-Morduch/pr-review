import { actionsOf, PR_STATE_ORDER, type PrMore, type PrState, type PrStateId, type StateShape } from './prState'

/** Something the page itself found out, beside the state of the PR: a failure, files that can be skipped, a finding. */
export interface StripNotice {
  id: string
  label: string
  sub?: string
  shape: StateShape
  // It leads the strip when the state is this one or a less urgent one. Without it, it always waits behind "2 more".
  leadsFrom?: PrStateId
}

export interface Strip<Notice extends StripNotice> {
  lead: { state: PrState; notice?: undefined } | { notice: Notice; state?: undefined } | null
  notices: Notice[]
  states: PrMore[]
}

/** One message leads the strip; everything else that is true waits behind "2 more". */
export const stripOf = <Notice extends StripNotice>(state: PrState | null, notices: readonly Notice[]): Strip<Notice> => {
  const rank = state ? PR_STATE_ORDER.indexOf(state.id) : PR_STATE_ORDER.length
  const leading = notices.find((notice) => notice.leadsFrom && PR_STATE_ORDER.indexOf(notice.leadsFrom) <= rank)
  if (!leading) return { lead: state && { state }, notices: [...notices], states: state?.more ?? [] }
  const own: PrMore[] = state ? [{ id: state.id, label: state.label, sub: state.sub, shape: state.shape, actions: actionsOf(state) }] : []
  return { lead: { notice: leading }, notices: notices.filter((notice) => notice !== leading), states: [...own, ...(state?.more ?? [])] }
}
