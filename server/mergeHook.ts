import { runRemoteNode } from './vm.ts'
import { HOOK_COMMIT_SCRIPT } from '../src/hub/mergeHookScript.ts'
import { hookCommitMessage, hookCommitRefusal, type HookDecision, type HookOffer } from '../src/hub/mergeDecisions.ts'


export interface HookCommitPlace {
  host: string
  cwd: string
  branch: string
}

type MachineAnswer = { ok: true; commit?: string; moved?: boolean } | { ok: false; why: string }

const onMachine = (decision: HookDecision, place: HookCommitPlace, commit: boolean) =>
  runRemoteNode<MachineAnswer>(
    HOOK_COMMIT_SCRIPT,
    { cwd: place.cwd, branch: place.branch, baseRef: decision.baseRef, head: decision.head, base: decision.base, tree: decision.tree, paths: decision.paths, message: hookCommitMessage(decision, place.branch), commit },
    place.host,
    240_000,
  )

export const hookOfferOf = async (decision: HookDecision, place: HookCommitPlace): Promise<HookOffer> => {
  const refused = hookCommitRefusal(decision)
  if (refused) return { commit: false, why: refused }
  const answer = await onMachine(decision, place, false).catch((error: unknown): MachineAnswer => ({ ok: false, why: `The machine could not check the merge: ${error instanceof Error ? error.message : String(error)}` }))
  return answer.ok ? { commit: true } : { commit: false, why: answer.why }
}

export const commitPastHook = async (decision: HookDecision, place: HookCommitPlace): Promise<MachineAnswer> => {
  const refused = hookCommitRefusal(decision)
  if (refused) return { ok: false, why: refused }
  return onMachine(decision, place, true)
}
