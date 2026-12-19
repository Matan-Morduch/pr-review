import type { DiffLine } from '../lib/diff'
import type { PendingFile } from './sections'
import { extractJson } from './sections'
import { type CommentReply, type FieldNote, REPLY_STATUSES, type ReplyStatus, type ReviewComment } from './types'

export interface PrContext {
  repo: string
  number: number
  title: string
  baseRef: string
  headRef: string
  headSha: string
  worktree: string
}

const describePr = (pr: PrContext) =>
  `PR ${pr.repo}#${pr.number} "${pr.title}" — branch \`${pr.headRef}\` into \`${pr.baseRef}\`, reviewed at commit ${pr.headSha}. The branch is checked out at \`${pr.worktree}\`; work there.`

const describeRanges = (file: PendingFile) =>
  file.ranges.length === 0
    ? `- ${file.path} (whole file)`
    : `- ${file.path}: ${file.ranges.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(', ')}`

export interface OrderExtras {
  stackedBranches?: string[]
  lastReviewedSha?: string | null
}

const stackLines = (branches: string[] | undefined) =>
  branches && branches.length > 0
    ? ['', 'Branches built on this one, where code nothing calls yet may already be used (search them for future callers):', ...branches.map((branch) => `- origin/${branch}`)]
    : []

const removedLines = (pr: PrContext, lastReviewedSha: string | null | undefined) =>
  lastReviewedSha && lastReviewedSha !== pr.headSha
    ? [
        '',
        `Code removed since the last review: I last reviewed commit ${lastReviewedSha}. Run \`git diff ${lastReviewedSha}..${pr.headSha}\` and treat every line it removes as the "code removed since the last review" list of the rules.`,
      ]
    : []

export const orderPrompt = (
  pr: PrContext,
  pending: PendingFile[],
  cycleNumber: number,
  skill: string,
  typesFirst: string | null = null,
  reason = '',
  extras: OrderExtras = {},
): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `This is review cycle ${cycleNumber}. Split the code I still have to review into ordered review sections.`,
    ...(reason.trim() ? [`I am asking for a new order because: ${reason.trim()} — make sure the new order fixes that.`] : []),
    '',
    'Follow these rules exactly — they define the order and the size of sections:',
    '',
    '<review-order-rules>',
    skill.trim(),
    ...(typesFirst ? ['', typesFirst.trim()] : []),
    '</review-order-rules>',
    '',
    'Cover exactly these changed lines (line numbers of the NEW file at that commit; nothing else needs review):',
    ...pending.map(describeRanges),
    ...stackLines(extras.stackedBranches),
    ...removedLines(pr, extras.lastReviewedSha),
    '',
    `To read the change: \`git fetch origin ${pr.headRef} ${pr.baseRef}\`, then \`git diff origin/${pr.baseRef}...${pr.headSha}\`.`,
    'Do NOT modify, commit or push anything for this request.',
    '',
    'End your reply with exactly one fenced json block of this shape. List sections in reading order; `parent` is the `id` of the section that calls this one, or null for a root; `tag`, `what`, `calledBy` and `context` are described in the rules; `context` may be an empty list; omit start/end only for a whole file:',
    '```json',
    typesFirst
      ? '{"sections":[{"id":"a","parent":null,"kind":"code","tag":"logic","title":"...","what":"...","calledBy":["..."],"defines":["..."],"context":[{"path":"path/in/repo","start":1,"end":9}],"ranges":[{"path":"path/in/repo","start":10,"end":42}]}]}'
      : '{"sections":[{"id":"a","parent":null,"tag":"logic","title":"...","what":"...","calledBy":["..."],"context":[{"path":"path/in/repo","start":1,"end":9}],"ranges":[{"path":"path/in/repo","start":10,"end":42}]}]}',
    '```',
  ].join('\n')

const READABLE =
  'Write for fast reading: short markdown — lead with the direct answer in one sentence, then at most a few short bullets, **bold** the key terms, `code` for identifiers. No headings, no preamble.'

const SIGN = { add: '+', del: '-', ctx: ' ' } as const

const READ_ONLY =
  'This answer is read-only: the review app runs questions so that you cannot change files, commit or push, by its own design and not by my settings or config, so never tell me to change a setting to unblock it. To have a change made, I press Add to review, then Send review: that review run can edit, commit and push.'

const CHANGE_LATER =
  READ_ONLY +
  ' Nothing you say here is remembered as a task. So when I ask for a change, or say yes to one you proposed, do not write that you noted it or will do it later. Instead end your answer with one line per change, exactly in this form: `REVIEW-REQUEST: <the change as one self-contained instruction, naming the identifiers>`. The app shows me each such line as a suggestion with a button that adds it to my next review; unless I press it, nothing happens. Write no such line when I only asked a question.'

export const explainPrompt = (pr: PrContext, section: { title: string; why: string }, path: string, lines: DiffLine[]): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `I am looking at one part of the review section "${section.title}"${section.why ? ` (${section.why})` : ''}, in \`${path}\`.`,
    'Explain ONLY the change in the lines below — not the rest of the file, not the rest of the PR.',
    'Say what changed, why it is needed, and what calls it or depends on it. Read the surrounding code if you need to, but keep the answer about these lines.',
    `${READABLE} At most about 120 words. Do NOT modify, commit or push anything.`,
    '',
    'Lines (new-file line numbers; "-" lines were removed):',
    ...lines.map((line) => `${String(line.newNo ?? line.oldNo ?? '').padStart(5)} ${SIGN[line.kind]}${line.text}`),
  ].join('\n')

export const fieldsPrompt = (
  pr: PrContext,
  typeTitle: string,
  shown: { path: string; lines: DiffLine[] }[],
  steps: { id: string; title: string }[],
): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `List every field or member of the type shown below ("${typeTitle}"), so I can understand the type before judging it.`,
    'For each one give: `purpose` — one short plain sentence saying why it exists; `setIn` — ids of the review steps whose code writes it; `readIn` — ids of the review steps whose code reads it.',
    'Use only step ids from the list below; an empty list when no step does. Read the code to be sure. Do NOT modify, commit or push anything.',
    '',
    'Review steps:',
    ...steps.map((step) => `- ${step.id}: ${step.title}`),
    '',
    ...shown.flatMap((file) => [
      `${file.path}:`,
      ...file.lines.map((line) => `${String(line.newNo ?? line.oldNo ?? '').padStart(5)} ${SIGN[line.kind]}${line.text}`),
    ]),
    '',
    'End your reply with exactly one fenced json block:',
    '```json',
    '{"fields":[{"name":"...","purpose":"...","setIn":["s3"],"readIn":["s7"]}]}',
    '```',
  ].join('\n')

export const parseFields = (text: string, validIds: ReadonlySet<string>): FieldNote[] => {
  const json = extractJson(text)
  if (!isRecord(json) || !Array.isArray(json.fields)) throw new Error('The JSON block has no "fields" list.')
  const ids = (value: unknown) =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : []
  return json.fields.flatMap((value: unknown) =>
    isRecord(value) && typeof value.name === 'string'
      ? [
          {
            name: value.name,
            purpose: typeof value.purpose === 'string' ? value.purpose : '',
            setIn: ids(value.setIn),
            readIn: ids(value.readIn),
          },
        ]
      : [],
  )
}

export const askPrompt = (pr: PrContext, path: string, lineLabel: string, context: DiffLine[], question: string): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `I have a question about \`${path}\` ${lineLabel}. ${READABLE} Read whatever code you need to be sure. Do NOT modify, commit or push anything.`,
    '',
    'The code around it (new-file line numbers; "-" lines were removed):',
    ...context.map((line) => `${String(line.newNo ?? line.oldNo ?? '').padStart(5)} ${SIGN[line.kind]}${line.text}`),
    '',
    CHANGE_LATER,
    '',
    `Question: ${question}`,
  ].join('\n')

export const followUpPrompt = (path: string, lineLabel: string, question: string): string =>
  `Follow-up on \`${path}\` ${lineLabel} (same rules: short readable markdown; ${READ_ONLY} If I ask for or agree to a change, do not say you noted it, end with one line \`REVIEW-REQUEST: <the change as one self-contained instruction>\` per change and the app offers it to me as a suggestion for my next review; change nothing): ${question}`

export const stepAskPrompt = (pr: PrContext, step: { title: string; why: string; paths: string[] }, question: string): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `I have a question about the review step "${step.title}" as a whole${step.why ? ` (${step.why})` : ''}. Its code is in ${step.paths.map((path) => `\`${path}\``).join(', ')}. ${READABLE} Read whatever code you need to be sure. Do NOT modify, commit or push anything.`,
    '',
    CHANGE_LATER,
    '',
    `Question: ${question}`,
  ].join('\n')

export const sessionAskPrompt = (question: string): string =>
  [question, '', '(This is a question from the review app: answer only. Do not change, commit, push or post anything.', CHANGE_LATER + ')'].join('\n')

const describeComment = (comment: ReviewComment, earlier: string | undefined) =>
  [
    `### Comment ${comment.id}${comment.replyTo === undefined ? '' : ` (follow-up to comment ${comment.replyTo})`}`,
    comment.path ? `Where: ${comment.path} ${comment.lineLabel}` : `Where: ${comment.lineLabel}`,
    comment.excerpt ? `Code: \`${comment.excerpt.trim().slice(0, 200)}\`` : null,
    earlier ? `Earlier in this thread:\n${earlier}` : null,
    `Me: ${comment.text}`,
  ]
    .filter((part) => part !== null)
    .join('\n')

const BUSY_RULE = [
  'Before anything else, check that the checkout is free: run `git status` there.',
  'It is BUSY when a merge, rebase, cherry-pick or revert is in progress, or tracked files have uncommitted changes that this Claude session did not make (what your own earlier turns in this session wrote is yours). Someone else is working there.',
  'If it is busy: change nothing, commit nothing, do not stash, reset or finish their work, and do not answer the comments. Reply only with the blocked json described at the end. My review is then kept and sent again by itself once the checkout is free.',
].join(' ')

const writeRights = (branch: string) =>
  `This review run may edit files, commit, and push to \`origin ${branch}\`; only force pushes, pushes to main or master, merging and marking the PR ready are blocked. Any list of denied git or gh commands quoted earlier in this session belonged to a read-only question and do not apply to this run.`

const ownLeftovers = (files: number) =>
  `The uncommitted changes in ${files} file${files === 1 ? '' : 's'} were written by this session during an earlier review cycle (the app checked their times), so they are your own work, not someone else's: the checkout is free for you. Look at them with \`git diff\`, then do what my comments ask; when you change code, commit them with it.`

const afterHold = (reason: string, writtenAt: string) =>
  [
    `This review was held back earlier because the checkout was busy (${reason}). It is free now, and the branch may have moved since I wrote the comments at commit ${writtenAt}.`,
    `So first see what changed: \`git log --oneline ${writtenAt}..HEAD\` and \`git diff ${writtenAt} HEAD\` for the files my comments point to.`,
    'Then, per comment: if the code it points to is still there and the request still makes sense, do it as usual. If the new commits already did it, reply `done` and say which commit did. If they removed or reshaped the code so the request no longer fits, do NOT guess: reply with status `question`, say in one sentence what changed, and ask what I want now.',
  ].join(' ')

export const reviewPrompt = (
  pr: PrContext,
  comments: ReviewComment[],
  cycleNumber: number,
  rules = '',
  earlier: Readonly<Record<number, string>> = {},
  held: { reason: string; writtenAt: string } | null = null,
  ownChanges = 0,
): string =>
  [
    `Review cycle ${cycleNumber} of ${describePr(pr)}`,
    writeRights(pr.headRef),
    BUSY_RULE,
    ...(ownChanges > 0 ? [ownLeftovers(ownChanges)] : held === null ? [] : [afterHold(held.reason, held.writtenAt)]),
    'Below are my review comments. A comment can hold requests, questions, or both: change the code for every request, answer every question, and ask me back when something is unclear — do not guess.',
    `When code changed: follow the repo rules, run the relevant tests, commit, and push to \`origin ${pr.headRef}\`.`,
    ...(rules.trim()
      ? ['Follow these rules exactly — they define what to do and how to write each reply:', `<review-reply-rules>\n${rules.trim()}\n</review-reply-rules>`]
      : []),
    '',
    ...comments.map((comment) => describeComment(comment, earlier[comment.id])),
    '',
    'End your reply with exactly one fenced json block, one reply per comment id:',
    '```json',
    '{"summary":"what you did overall, two sentences at most","replies":[{"id":1,"status":"done | partly | not-done | answered | question","text":"..."}]}',
    '```',
    'If the checkout is busy (rule above), the json block is instead exactly: {"blocked":"one sentence: what is in progress there"} — no replies.',
  ].join('\n\n')

export const commentFollowUpPrompt = (
  pr: PrContext,
  where: { id: number; path: string | null; lineLabel: string; excerpt: string },
  earlier: string,
  question: string,
): string =>
  [
    `I am reviewing ${describePr(pr)}`,
    `This continues my review comment ${where.id} on ${where.path ? `\`${where.path}\` ${where.lineLabel}` : where.lineLabel}.${where.excerpt ? ` Code: \`${where.excerpt.trim().slice(0, 200)}\`` : ''}`,
    `Answer only what I ask now. ${READABLE} Read whatever code you need to be sure. Do NOT modify, commit or push anything.`,
    CHANGE_LATER,
    '',
    'The thread so far:',
    earlier,
    '',
    `Me: ${question}`,
  ].join('\n')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

const LEGACY_STATUS: Record<string, ReplyStatus> = { fixed: 'done', declined: 'not-done' }

export const toStatus = (value: unknown): ReplyStatus =>
  REPLY_STATUSES.find((status) => status === value) ?? LEGACY_STATUS[String(value)] ?? 'answered'

export const parseReviewResult = (text: string): { summary: string; replies: CommentReply[]; blocked: string | null } => {
  const json = extractJson(text)
  if (!isRecord(json)) throw new Error('The JSON block is not an object.')
  const replies = Array.isArray(json.replies) ? json.replies : []
  return {
    blocked: typeof json.blocked === 'string' && json.blocked.trim() ? json.blocked.trim() : null,
    summary: typeof json.summary === 'string' ? json.summary : '',
    replies: replies.flatMap((value: unknown) =>
      isRecord(value) && typeof value.id === 'number'
        ? [{ id: value.id, status: toStatus(value.status), text: typeof value.text === 'string' ? value.text : '' }]
        : [],
    ),
  }
}
