import { toStatus } from './prompts'
import { depthsOf } from './sections'
import type { OrderEntry, ReviewCycle, ReviewState, Section } from './types'

const lineCount = (section: Section) => Object.values(section.keys).flat().length
const filesOf = (section: Section) => Object.keys(section.keys).map((path) => path.slice(path.lastIndexOf('/') + 1))
const quote = (text: string) => text.trim().split('\n').map((line) => `> ${line}`).join('\n')
const minutes = (ms: number | undefined) => {
  if (ms === undefined) return 'unknown'
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const outline = (cycle: ReviewCycle, state: ReviewState): string[] => {
  const sections = (cycle.sections ?? []).filter((section) => section.kind !== 'orientation')
  const depths = depthsOf(sections)
  return sections.flatMap((section, position) => {
    const notes = (state.toolNotes ?? []).filter((note) => note.cycle === cycle.number && note.sectionId === section.id)
    const comments = cycle.comments.filter((comment) => comment.sectionId === section.id).length
    const head = `${'  '.repeat(depths.get(section.id) ?? 0)}- ${position + 1}. **${section.title}**${section.kind && section.kind !== 'code' ? ` [${section.kind}]` : ''} — ${lineCount(section)} lines in ${filesOf(section).join(', ') || 'no file'}${comments > 0 ? ` — ${comments} review comment${comments === 1 ? '' : 's'}` : ''}`
    const what = section.why ? [`${'  '.repeat((depths.get(section.id) ?? 0) + 1)}what: ${section.why}`] : []
    const isRoot = (depths.get(section.id) ?? 0) === 0 && (section.kind ?? 'code') === 'code'
    const wayIn = isRoot ? [`  way in: ${(section.calledBy ?? []).join('; ') || 'not given'}`] : []
    return [head, ...what, ...wayIn, ...notes.map((note) => `${'  '.repeat((depths.get(section.id) ?? 0) + 1)}TOOL NOTE #${note.id}: ${note.text.replace(/\s+/g, ' ')}`)]
  })
}

export const feedbackReport = (pr: string, state: ReviewState, orderLog: OrderEntry[]): string => {
  const notes = state.toolNotes ?? []
  const orders = orderLog.filter((entry) => entry.pr === pr)
  const lines: string[] = [
    `# Review-tool feedback for ${pr}`,
    '',
    'Purpose: the reviewer wrote notes about the review TOOL (not about the code) while reviewing this PR.',
    'Use them, together with the order Claude produced and how the review went, to improve the rules that drive the tool:',
    '',
    '- `skills/review-order/SKILL.md` — how the change is split into steps and ordered',
    '- `skills/review-order/types-first.md` — the optional "types: approve last" addendum',
    '- `skills/review-reply/SKILL.md` — how Claude answers review comments',
    '',
    'A note that is about the app itself (layout, buttons, behaviour) is a code change in this repo, not a rule change.',
    '',
    `## Tool notes (${notes.length})`,
    '',
    ...(notes.length === 0 ? ['None.', ''] : []),
    ...notes.flatMap((note) => [
      `### Note #${note.id} — cycle ${note.cycle}, step ${note.step} of ${note.of}: ${note.sectionTitle}`,
      quote(note.text),
      '',
    ]),
    `## Ordering runs (${orders.length})`,
    '',
    ...(orders.length === 0 ? ['None recorded.', ''] : []),
    ...orders.map(
      (entry) =>
        `- cycle ${entry.cycle}, ${entry.startedAt}: ${entry.status}, took ${minutes(entry.durationMs)}, ${entry.pendingLines} lines in ${entry.pendingFiles} files → ${entry.sections ?? '?'} steps, ${entry.unsortedLines ?? '?'} unsorted lines, types-approve-last ${entry.typesFirst ? 'on' : 'off'}. Reason: ${entry.reason || 'none'}${entry.error ? `. Error: ${entry.error}` : ''}`,
    ),
    '',
  ]
  for (const cycle of state.cycles) {
    lines.push(
      `## Cycle ${cycle.number} at ${cycle.headSha.slice(0, 10)}`,
      '',
      `Started ${cycle.startedAt}; review ${cycle.sentAt ? `sent ${cycle.sentAt}` : 'not sent'}${cycle.finishedAt ? `, answered ${cycle.finishedAt}` : ''}.`,
      '',
      `### Order (${(cycle.sections ?? []).filter((section) => section.kind !== 'orientation').length} steps; indent = called by the step above)`,
      '',
      ...(cycle.sections ? outline(cycle, state) : ['No order was generated in this cycle.']),
      '',
      `### Review comments and replies (${cycle.comments.length})`,
      '',
      ...(cycle.comments.length === 0 ? ['None.', ''] : []),
    )
    for (const comment of cycle.comments) {
      const reply = cycle.replies.find((candidate) => candidate.id === comment.id)
      lines.push(
        `#### Comment #${comment.id}${comment.replyTo === undefined ? '' : ` (follow-up to #${comment.replyTo})`} — ${comment.path ?? ''} ${comment.lineLabel}`.trimEnd(),
        quote(comment.text),
        '',
        reply ? `Reply [${toStatus(reply.status)}]:` : 'No reply.',
        ...(reply ? [quote(reply.text)] : []),
        '',
      )
    }
    if (cycle.summary) lines.push('### Claude\'s summary', '', quote(cycle.summary), '')
  }
  lines.push(`## Questions asked on lines (${state.questions.length})`, '', 'Each one is a place where the code was not clear from the step alone.', '')
  for (const thread of state.questions) {
    lines.push(`- ${thread.path} ${thread.lineLabel}: ${thread.messages.filter((message) => message.role === 'me').map((message) => message.text.replace(/\s+/g, ' ')).join(' / ')}`)
  }
  return `${lines.join('\n')}\n`
}
