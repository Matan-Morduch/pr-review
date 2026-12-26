import { type ActionId, ACTIONS, type Level, type Levels } from './autopilot'

export interface PolicyDraft {
  on?: boolean
  levels?: Partial<Levels>
  // Take the choice for all projects, or leave it.
  follows?: boolean
  // The list of actions is open; not a change by itself.
  custom?: true
}

const KEY = 'pr-review.autopilot-drafts'

// Only what still differs from the saved table is a change; a click back to where it was leaves nothing to save.
export const changesOf = (draft: PolicyDraft, saved: { on: boolean; levels: Levels; follows?: boolean }): PolicyDraft | null => {
  if (draft.follows === true) return saved.follows === false ? { follows: true } : null
  const levels = Object.fromEntries(ACTIONS.flatMap(({ id, levels: allowed }) => (draft.levels?.[id] && draft.levels[id] !== saved.levels[id] && allowed.includes(draft.levels[id]) ? [[id, draft.levels[id]]] : []))) as Partial<Levels>
  const on = draft.on !== undefined && draft.on !== saved.on ? draft.on : undefined
  const changed = { ...(draft.follows === false && saved.follows === true ? { follows: false } : {}), ...(on === undefined ? {} : { on }), ...(Object.keys(levels).length > 0 ? { levels } : {}) }
  return Object.keys(changed).length > 0 ? changed : null
}

export const withLevel = (draft: PolicyDraft, action: ActionId, level: Level): PolicyDraft => ({ ...draft, levels: { ...draft.levels, [action]: level } })

type Box = Pick<Storage, 'getItem' | 'setItem'>

const readAll = (box: Box): Record<string, PolicyDraft> => {
  try {
    const found: unknown = JSON.parse(box.getItem(KEY) ?? '{}')
    return typeof found === 'object' && found !== null ? (found as Record<string, PolicyDraft>) : {}
  } catch {
    return {}
  }
}

export const readDraft = (box: Box, project: string): PolicyDraft => {
  const found = readAll(box)[project]
  return typeof found === 'object' && found !== null ? found : {}
}

export const writeDraft = (box: Box, project: string, draft: PolicyDraft | null): void => {
  const { [project]: _before, ...others } = readAll(box)
  try {
    box.setItem(KEY, JSON.stringify(draft ? { ...others, [project]: draft } : others))
  } catch {
    return
  }
}
