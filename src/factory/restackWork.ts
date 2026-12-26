import type { HubPr, HubProject } from '../hub/hub'
import { prTitleParts, sliceWord } from '../lib/prTitle'
import type { PrFacts } from './prState'
import type { Policy } from './autopilot'
import type { Candidate } from './autopilotWork'
import { stackPrs, updatePlan } from './itemFeature'

// By itself only: on Ask me the Next card of the feature is the question, with its button.
export const restackCandidates = (project: HubProject, policy: Policy, now: { busy: boolean; tried: ReadonlySet<string> }): Candidate[] => {
  if (policy.levels.restack !== 'self' || now.busy) return []
  const step = updatePlan(stackPrs(project)).find((candidate) => candidate.ontoMerged)
  if (!step) return []
  const { pr, onto } = step
  const key = `restack:${pr.repo}#${pr.number}:${pr.headSha}:${onto.headSha}`
  if (now.tried.has(key)) return []
  return [{ key, action: 'restack', project: project.ticket, subject: `#${pr.number}`, title: `Update #${pr.number} to ${onto.baseRef}`, why: `#${onto.number} is merged, and #${pr.number} still shows its changes`, doing: { type: 'restack', ticket: project.ticket } }]
}

const shortName = (pr: Pick<HubPr, 'number' | 'title'>) => sliceWord(prTitleParts(pr.title).slice) || `#${pr.number}`

export const parentMergedOf = (project: HubProject | null, pr: Pick<HubPr, 'repo' | 'number'> | null): PrFacts['parentMerged'] => {
  const step = project && pr ? updatePlan(stackPrs(project)).find((candidate) => candidate.ontoMerged && candidate.pr.repo === pr.repo && candidate.pr.number === pr.number) : undefined
  return step ? { pr: shortName(step.pr), parent: shortName(step.onto), parentNumber: step.onto.number, base: step.onto.baseRef } : null
}
