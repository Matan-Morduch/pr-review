import type { AlertChannels } from '../hub/alertChannels'
import { untrusted, UNTRUSTED_RULE } from '../lib/untrusted'
import { DEMO_CHECK_ASK } from '../factory/featureCheck'
import { RUN_AS_YOU_RULE } from './runAsYou'
import { MARK_READY_RULE, READY_WHEN_ASKED } from '../lib/runPolicy'
import { BUG_TICKET_FORMAT } from '../hub/jobs'
import type { SideTurn } from '../lib/btw'
import type { Answer, DesignBoard, LaunchMode, Question, Slice, WorkItem } from './work'
import { answersText } from './work'
import { ASSESS_BY_HAND, FIX_BY_HAND, NEVER_COMMIT_NOTES } from './bugFlow'
import { ownerName } from '../lib/owner'

export const SAFETY = () =>
  `Rules for this whole conversation: never merge a pull request, never mark one ready for review, never touch production (no writes to production databases, services or settings), and never post to Slack or write to Linear unless the step you are given says so in plain words. Pull requests you open are drafts. ${ownerName()} reads your answers in the PR Review app. ${UNTRUSTED_RULE}`

export const ANSWER_LAST = 'End your answer with one line of JSON and nothing after it, in exactly the shape below.'

const linksText = (item: Pick<WorkItem, 'links'>) => (item.links.length > 0 ? item.links.map((link) => `- ${link.url} (${link.kind})`).join('\n') : '(none)')

const designText = (boards: readonly DesignBoard[], dir: string | null) =>
  boards.length === 0
    ? 'No design was read.'
    : [
        `The design canvas was read on the team machine${dir ? ` and its boards are saved on this machine in ${dir}` : ''}:`,
        ...boards.map((board) => `- ${board.name}: ${board.title}. ${board.summary}`),
      ].join('\n')

const TITLE_RULE = (item: WorkItem) =>
  `This work has no name yet. Start your first answer with one line: [title] followed by 3 to 8 words that say what the work is about, the way a ticket title would${item.kind === 'ticket' && item.ticket ? `, starting with ${item.ticket} and then the ticket's subject` : ''}. Name the goal, not the first words of ${ownerName()}'s notes and not a link.`

export const ALERT_NOTES = 'From the alert “'
// Notes written before the owner's name was known, or before the app had one, still count as the owner's own words.
const ADDS = () => ['Matan', 'the owner', ownerName()].map((name) => `\n\n${name} adds: `)

// "Turn into an idea" fills the notes with the findings of an alert; only what stands after "… adds" is the owner's own.
const notesText = (notes: string): string => {
  if (!notes.startsWith(ALERT_NOTES)) return `${ownerName()}'s notes:\n${notes}`
  const [added, mark] = ADDS().map((text) => [notes.lastIndexOf(text), text] as const).reduce((best, next) => (next[0] > best[0] ? next : best))
  return [untrusted('the findings on an alert', added < 0 ? notes : notes.slice(0, added)), added < 0 ? '' : `${ownerName()}'s notes:\n${notes.slice(added + mark.length)}`].filter(Boolean).join('\n')
}

export const workIntro = (item: WorkItem, filesDir: string, worktree: string) =>
  [
    SAFETY(),
    '',
    item.kind === 'ticket'
      ? `You are the Claude responsible for ticket ${item.ticket ?? '(no id yet)'} from ${ownerName()}'s first read of it to the agents that build it. ${ownerName()} will ask you questions and add context at every step; you keep the whole picture.`
      : item.kind === 'idea'
        ? `You are thinking an idea through with ${ownerName()}. There is no ticket yet. Research the code when it helps; when the idea is settled you will draft a Linear ticket.`
        : item.kind === 'task'
          ? `You are doing a task for ${ownerName()}, described in ${ownerName()}'s notes. First you plan and ${ownerName()} approves; then you do the steps, and you stop to ask ${ownerName()} before anything that writes outside this machine.`
          : `You are investigating an alert for ${ownerName()}. Read only until ${ownerName()} picks a next step.`,
    '',
    `Your git worktree for this work is ${worktree}. Make every change there, never in another checkout.`,
    `Links ${ownerName()} gave:\n${linksText(item)}`,
    item.notes.trim() ? notesText(item.notes.trim()) : `${ownerName()} wrote no notes yet.`,
    item.design.length > 0 ? designText(item.design, filesDir.replace(/files$/, 'design')) : '',
    item.files.length > 0 ? `Files from ${ownerName()}, saved in ${filesDir}: ${item.files.map((file) => file.name).join(', ')}` : '',
    item.title.trim() ? '' : TITLE_RULE(item),
  ]
    .filter(Boolean)
    .join('\n')

export const designPrompt = (canvasLinks: readonly string[], saveDir: string) =>
  [
    'Read only. Change nothing anywhere.',
    `Read these claude.ai links with your artifact tools (the Artifact tool, or the claude-artifacts tools): ${canvasLinks.join(', ')}. A Claude Design canvas is an artifact made from a type: read_artifact does not serve it, so call list_files on it and read each project/*.dc.html board with read_file (one path a call). For a plain artifact page read the page itself.`,
    `For each board (each project/*.dc.html file, or the page itself when it has no boards), save its HTML unchanged as a file in ${saveDir} (create the folder), named after the board, ending in .html.`,
    'Then describe each board in two or three sentences: what the screen shows and what the user can do there.',
    ANSWER_LAST,
    '{"boards": [{"name": "Board name", "title": "What the screen is", "summary": "Two or three sentences.", "file": "BoardName.html"}]}',
  ].join('\n')

export const understandPrompt = (item: WorkItem, designDir: string | null) =>
  [
    'Step: understand. Read only, change nothing.',
    item.ticket ? `Read Linear ticket ${item.ticket} with its comments and attachments, and every linked Slack thread.` : 'Read every link above.',
    designText(item.design, designDir),
    `Then explain the feature to ${ownerName()} as a flow: the parts in the order a user meets them. For each part name the design board that shows it (exact board name from the list, or null).`,
    'List the edge cases with where each comes from (ticket, design, Slack, code), and the points that are still unclear.',
    'Write for a developer who has not read the ticket. Short sentences.',
    ANSWER_LAST,
    '{"understand": {"summary": "One sentence.", "parts": [{"title": "", "text": "", "board": null}], "edgeCases": [{"when": "", "then": "", "source": ""}], "unclear": [""]}}',
  ].join('\n')

const QJSON = '{"key": "1", "label": "", "detail": ""}'
// A question the ticket already answers costs the owner a round trip and reads as if the ticket was never read.
const TICKET_DECIDES = () => `The ticket is ${ownerName()}’s product decision. Before you keep a question, look for its answer in the ticket’s description and comments: do not ask what the ticket already answers, even when today’s code works differently (changing the code is the work), and write that answer into the spec instead. Ask only where the ticket says nothing, or where two of its parts truly contradict each other. In each question’s evidence, quote the ticket lines you checked, or say that the ticket says nothing about it.`

const IDEA_SECTIONS = ['Goal: one line', 'Why: the problem, with the numbers that show it', 'Today: how it works now (a table is fine where it helps)', 'Proposal', 'Keep / Change / Drop', 'Decided: each settled question with the answer and why', 'Next step'].map((section) => `## ${section}`).join(', ')

const IDEA_QUESTIONS = () => `List every question that is still open, at most 5, as cards for ${ownerName()}: for each give 2 or 3 options with what each one leads to, your recommended option and why, the evidence, and risky: true when it touches money, customer data or messages to customers. Keep the id and exact wording of an open question that did not change, so its answer stays; leave out every settled one.`

export const ideaDocRule = (ideaPath: string) =>
  `Keep the idea document at ${ideaPath} up to date (create it the first time, then edit it; it is outside the repo on purpose). It is the page ${ownerName()} reads, so write it for that reader: markdown, short sentences, ids, numbers and file:line kept, with exactly these sections in this order: ${IDEA_SECTIONS}. Open questions do not go in the document: they go in the JSON below.`

const IDEA_JSON = `{"questions": [{"id": "i1", "question": "", "why": "", "options": [${QJSON}], "recommended": "1", "evidence": "", "risky": false}]}`

export const ideaDecidePrompt = (decisions: string, ideaPath: string) =>
  [
    `Step: ${ownerName()} decided open questions of the idea.`,
    decisions,
    `Write each decision into the idea document, under Decided and wherever it changes the proposal. ${ideaDocRule(ideaPath)}`,
    IDEA_QUESTIONS(),
    ANSWER_LAST,
    IDEA_JSON,
  ].join('\n')

const PLAN_IN_CHAT =
  'When what you will do is no longer what the plan in the app says, add the whole plan as it is now to that line of JSON, so the app shows it in place of the old one: "plan": [{"title": "", "detail": "", "asksFirst": false, "done": false}]. At most 12 steps, "done": true on each finished one. From then on the step ids are s1, s2… in that order.'

const TASK_NOT_STARTED = () =>
  `${ownerName()} has not approved your plan in the app yet. When the message is only a question, just answer it, without JSON. When it changes the plan, end with the whole new plan. When it lets you start, that is the approval: say so with "started": true, send the plan you follow, and work as in the run step: a line "[step:ID] a few words" each time you finish a step, and stop before a step that asks ${ownerName()} first.\n${ANSWER_LAST}\n{"started": false, "plan": [{"title": "", "detail": "", "asksFirst": false, "done": false}], "questions": [""]}`

const TASK_CHAT = (old: boolean) =>
  `The plan of this task is approved. When ${ownerName()}'s message lets you do work on it, work as in the run step: a line "[step:ID] a few words" each time you finish a step, stop before the next step that asks ${ownerName()} first, and end with the task report below (status waiting, done or blocked). When the message is only a question, just answer it.\n${ANSWER_LAST}\n${REPORT_SHAPE()}\n${PLAN_IN_CHAT} ${old ? `The plan the app shows is out of date: ${ownerName()} let you start in this chat after you wrote it. Send the plan you follow now with this answer, also when the message is only a question; then the line of JSON may hold only "plan".` : 'When the plan did not change, leave "plan" out.'}`

const PAGES_IN_CHAT = () =>
  `You can open, make and update claude.ai pages (artifacts) here with your claude-artifacts tools. When ${ownerName()} asks for a page or a document to look at, publish it as a page and give the link: a new page is private to the account of this machine. When ${ownerName()} names a page to follow, read that very page first; if it is refused, say so before you make anything, and do not follow another one in its place.`

const SPLIT_CHAT =
  'If you change the tasks or the split, update tasks.md and work-split.md in your worktree, then end your answer with one line of JSON and nothing after it: the whole updated split, every slice and not only the ones that changed, in exactly the shape below. When the split did not change, leave the JSON line out.\n{"slices": [{"id": "S1", "title": "", "lane": "go", "dependsOn": [], "tasks": 0, "summary": ""}]}'

// Not a task; its plan waits for a yes; it was approved; or it was started in the chat and the app still shows the old plan.
export type TaskChat = false | 'plan' | true | 'old-plan'

export const askPrompt = (text: string, context: string, ideaPath: string | null, alert = false, task: TaskChat = false, split = false) =>
  [
    context,
    `${ownerName()} writes: ${text}`,
    READY_WHEN_ASKED(),
    PAGES_IN_CHAT(),
    ideaPath
      ? `Answer ${ownerName()}. Then ${ideaDocRule(ideaPath).replace(/^K/, 'k')}\n${IDEA_QUESTIONS()}\n${ANSWER_LAST}\n${IDEA_JSON}`
      : alert
        ? `Answer ${ownerName()}. Then keep the investigation page up to date: if anything you found changes, confirms or adds to the findings, end with the whole updated findings (not only what changed).\n${ALERT_FIELDS()}\n${ANSWER_LAST}\n${ALERT_JSON}`
        : task
          ? `Answer ${ownerName()}. ${task === 'plan' ? TASK_NOT_STARTED() : TASK_CHAT(task === 'old-plan')}`
          : [`Answer ${ownerName()}. If ${ownerName()} tells you to change the spec or the plan, change it in your worktree and say what you changed.`, ...(split ? [SPLIT_CHAT] : [])].join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')

export const specifyPrompt = (item: WorkItem, ideaPath: string | null = null) =>
  [
    'Step: specify, then clarify.',
    ...(ideaPath
      ? [`This ticket came from an idea ${ownerName()} already thought through with you. Its document is ${ideaPath}: start the spec from it. Every point under its Decided section is settled: write those into the spec's Clarifications section as answered, and do not ask them again.`]
      : []),
    `Run the Spec Kit specify step for ${item.ticket ?? 'this work'} in your worktree. Pick the right spec root by the repo's rules: go/, packages/frontend, a node-services/* package, or features/<name>/ when it spans packages. Follow that root's .specify setup and its hooks.`,
    `Then run the clarify step, but do not answer the questions yourself and do not ask them interactively: ${ownerName()} answers them in the app. Find at most 5 questions that change what gets built. For each give up to 3 options, your recommended option, why it matters, and the evidence (ticket, design board, Slack, code).`,
    TICKET_DECIDES(),
    ANSWER_LAST,
    '{"specDir": "go/specs/<folder>", "questions": [{"id": "q1", "question": "", "why": "", "options": [{"key": "1", "label": "", "detail": ""}], "recommended": "1", "evidence": "", "board": null}]}',
  ].join('\n')

export const answerPrompt = (questions: readonly Question[], answers: readonly Answer[]) =>
  [
    `Step: clarify answers from ${ownerName()}.`,
    answersText(questions, answers),
    `Write each answer into the spec the way the Spec Kit clarify step does (the Clarifications section and the requirements it changes). Use ${ownerName()}’s own words where ${ownerName()} wrote an own answer. If an answer raises a new question, or a question is still open, list it; otherwise return an empty list.`,
    TICKET_DECIDES(),
    ANSWER_LAST,
    '{"questions": [{"id": "q6", "question": "", "why": "", "options": [{"key": "1", "label": "", "detail": ""}], "recommended": "1", "evidence": "", "board": null}]}',
  ].join('\n')

export const clarifyAgainPrompt = (questions: readonly Question[], answers: readonly Answer[]) =>
  [
    `Step: clarify again. Things changed since you found the questions: decisions ${ownerName()} made in this conversation, ${ownerName()}'s answers, and the spec as it is now.`,
    `The questions as they stand:\n${answersText(questions, answers)}`,
    `Run the Spec Kit clarify step again, without answering for ${ownerName()} and without asking interactively. Treat every decision ${ownerName()} made in this conversation as settled. Do not change the spec: ${ownerName()} writes the answers into it from the app.`,
    'Return every question that is still open, at most 5. Keep the id and the exact wording of a question that is unchanged, so its answer stays. Give a question whose meaning changed a new wording under the same id. Give a new question a new id (the next unused qN). Leave out every question that is settled. For each give up to 3 options, your recommended option, why it matters and the evidence. In the text before the JSON, say in a few lines which questions you dropped and why, and what is new.',
    TICKET_DECIDES(),
    ANSWER_LAST,
    '{"questions": [{"id": "q6", "question": "", "why": "", "options": [{"key": "1", "label": "", "detail": ""}], "recommended": "1", "evidence": "", "board": null}]}',
  ].join('\n')

export const planPrompt = (decisions = '') =>
  [
    'Step: plan.',
    ...(decisions
      ? [`${ownerName()} decided the open points of the last audit:\n${decisions}`, 'Write each decision into plan.md (and research.md or quickstart.md when it belongs there): keep the plan you already have and change only what the decisions touch. Then run the audits again.']
      : []),
    'Run the Spec Kit plan step in your worktree, with its mandatory hooks (the cross-spec audit before, the architecture-readiness audit after). Do not continue past a hook that fails: report it.',
    `Give each audit a note of one short line. For every point a failing audit raises, add one decision for ${ownerName()} instead of a long note: a short question, why it matters, 2 or 3 options with what each leads to, your recommended option and why, the evidence, and risky: true when it touches money, customer data or messages to customers. Keep the id and exact wording of a decision that did not change. When every audit passes, decisions is empty.`,
    ANSWER_LAST,
    `{"audits": [{"name": "cross-spec audit", "status": "pass", "note": ""}], "decisions": [{"id": "a1", "question": "", "why": "", "options": [${QJSON}], "recommended": "1", "evidence": "", "risky": false}], "demoCheck": {"on": true, "why": ""}}`,
    DEMO_CHECK_ASK(),
  ].join('\n')

export const splitPrompt = () =>
  [
    'Step: tasks and split.',
    'Run the Spec Kit tasks step in your worktree, with its mandatory hooks (tasks-completeness audit before, implementation-readiness audit after).',
    'Then split the tasks into slices that one agent can build and open as one draft PR each. Give each slice an id (S1, S2… for backend, F1… for frontend), a lane, the slices it depends on, how many tasks it has and one line on what it does. Write the split to work-split.md next to tasks.md.',
    ANSWER_LAST,
    '{"audits": [{"name": "", "status": "pass", "note": ""}], "slices": [{"id": "S1", "title": "", "lane": "go", "dependsOn": [], "tasks": 0, "summary": ""}]}',
  ].join('\n')

export const SLICE_STAGES = () =>
  `Each slice runs the full stint chain of the orchestrating-speckit-subagents skill, every stint a fresh subagent: implement (speckit-implement); converge (speckit-converge until it reports converged, its fixes by the same agent); gap review (a read-only report, you rule each finding, the same agent applies the ruled fixes); then polish: a fresh agent that invokes the polishing-a-branch skill and runs it in full on the slice it did not write. Polish comes before the draft pull request, not before ready-for-review: only the polish agent opens the slice's draft pull request. Never skip, merge or shorten a stint, and never do a review yourself in place of one. If you think a stint should be skipped, write "[slice:ID] blocked: why" and ask ${ownerName()}.`

const SLICE_PROGRESS = () =>
  `So that ${ownerName()} can follow the build in the app, write one line on its own each time a slice moves on, exactly "[slice:ID] started", "[slice:ID] pr #NUMBER" when its draft pull request is open, "[slice:ID] done" when it is polished and its draft pull request is open, or "[slice:ID] blocked: why" when it cannot go on (for example "[slice:S1] pr #14800").`

const STAY = () => `Run each slice's subagent in the foreground and wait for it: this run ends when your answer ends, and a subagent still working in the background is stopped with it. Do not end your answer while a slice is still being built. End it only when every slice is done, or when you are blocked and need ${ownerName()}; then say which slices are done, which one stopped where, and what is left.`

const GOAL_JSON = '{"started": ["S1", "S2"], "done": ["S1"], "blocked": ""}'
const GOAL_FIELDS = () => `In that line, started lists every slice that has begun, done every slice that is finished, and blocked says in one sentence what you need from ${ownerName()}, or stays empty. When the line shows slices not done and nothing blocked, the app starts you again to go on, so only fill blocked when you truly cannot continue without ${ownerName()}.`

const resumeText = (already: readonly string[]) =>
  already.length > 0 ? `${already.join(', ')} ${already.length === 1 ? 'was' : 'were'} already started by an earlier run that stopped. First look at the worktree, the branches and the pull requests to see how far each got, keep the work already there, and go on from that point.` : ''

const STACK_SHAPE = (ticket: string | null) =>
  `Each slice gets its own branch and its own draft pull request. The first is based on master; every other one is based on the branch of the slice before it, and its pull request targets that branch. Put ${ticket ?? 'the ticket'} and the slice id in each title, and in each description the whole stack in order with this one marked.`

const dependsText = (slices: readonly Slice[]) => {
  const lines = slices.filter((slice) => slice.dependsOn.length > 0).map((slice) => `${slice.id} on ${slice.dependsOn.join(', ')}`)
  return lines.length > 0 ? `What each slice needs: ${lines.join('; ')}. The others need nothing before them.` : 'No slice needs another one before it.'
}

const spreadStackPrompt = (slices: readonly Slice[], parallel: number, ticket: string | null, already: readonly string[]) =>
  [
    'Step: build, as a stack of draft pull requests, spread over the machines below where that makes it faster.',
    resumeText(already),
    `The stack, in this order: ${slices.map((slice) => `${slice.id} (${slice.title})`).join(' → ')}.`,
    dependsText(slices),
    SLICE_STAGES(),
    STACK_SHAPE(ticket),
    `You lead. Build each slice here with a subagent, or hand it to a Claude session in herdr on another machine from the list below when that makes the stack faster: when a slice can be built at the same time as another one because it does not need that one's code. A slice can start once every slice it needs has its branch pushed. Base it on the branch of the slice before it in the stack when that is pushed, otherwise on the last slice it needs, and rebase it onto the slice before it once that one is ready. At most ${parallel} slices in progress at a time, here and in sessions together. When the slices can only be built one after another anyway, build them here.`,
    `Name each session ${ticket ? ticket.toLowerCase() : 'work'}-<slice id in lower case>. Its prompt holds the slice's tasks and the spec folder, its branch and the branch its pull request targets, the full stint chain above, the title and description rule, that it never merges a pull request and marks one ready for review only when ${ownerName()} asks for it in its own conversation, and that it opens its draft pull request only once polishing is done.`,
    'Sessions open only when your answer ends. So in a run where you hand slices off: push the branches they start from, write the [session] line and the "[slice:ID] started" line for each, and end your answer right away; the app opens them and starts you again at once to build your own slices. When only slices that sessions build are left, end your answer: the app watches GitHub and starts you again as soon as a session opens its draft pull request, so you can restack, point each pull request at the right branch and start what it unblocks.',
    'When an earlier slice changes after a later one is built, rebase the later branches onto it so the stack stays straight; rebase a session\'s branch only after its draft pull request is open.',
    'Never merge and never mark a pull request ready.',
    SLICE_PROGRESS(),
    `Run each subagent of your own in the foreground and wait for it: a subagent still working in the background is stopped when your answer ends. Do not end your answer while a slice of your own is still being built. When you are blocked and need ${ownerName()}, say which slices are done, which one stopped where, and what is left.`,
    ANSWER_LAST,
    `${GOAL_FIELDS()} done also lists the slices built in sessions whose draft pull request is open.`,
    GOAL_JSON,
  ]
    .filter(Boolean)
    .join('\n')

export const launchPrompt = (slices: readonly Slice[], mode: LaunchMode, parallel: number, ticket: string | null, already: readonly string[] = [], spread = false) =>
  mode === 'stacked' && spread
    ? spreadStackPrompt(slices, parallel, ticket, already)
    : mode === 'stacked'
    ? [
        'Step: build, as a stack of draft pull requests.',
        resumeText(already),
        `Build these slices one after another, in this order: ${slices.map((slice) => `${slice.id} (${slice.title})`).join(' → ')}.`,
        SLICE_STAGES(),
        'Start the next slice only when the one before it is polished.',
        STACK_SHAPE(ticket),
        'When an earlier slice changes after a later one is built, rebase the later branches onto it so the stack stays straight.',
        'Never merge and never mark a pull request ready.',
        SLICE_PROGRESS(),
        STAY(),
        ANSWER_LAST,
        GOAL_FIELDS(),
        GOAL_JSON,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        'Step: build.',
        resumeText(already),
        mode === 'herdr'
          ? `Start these slices now: ${slices.map((slice) => `${slice.id} (${slice.title})`).join(', ')}. Open a session for every one of them: the app already counted the free slots and the machine room, so do not hold any back; it starts the next ones itself when a slot frees up.`
          : `Start these slices now: ${slices.map((slice) => `${slice.id} (${slice.title})`).join(', ')}. At most ${parallel} at a time; start the next when one finishes.`,
        mode === 'herdr'
          ? `Give each slice its own Claude session in herdr, on the machine you choose from the machines list below. Push your branch first; then write one [session] line per slice, named ${ticket ? ticket.toLowerCase() : 'work'}-<slice id in lower case>, with base your branch (or, for a slice that needs another slice, the pushed branch of that slice, which its pull request then targets) and a prompt holding the slice's tasks and the spec folder and telling it to run speckit-converge until converged and then the polishing-a-branch skill in full before it opens its draft pull request. Then stop: the app opens the sessions and they keep working on their own.`
          : `Use subagents, one worktree per slice. ${SLICE_STAGES()} ${SLICE_PROGRESS()} ${STAY()}`,
        'Each slice ends as a draft pull request. Never merge and never mark a pull request ready.',
        ANSWER_LAST,
        ...(mode === 'herdr' ? ['{"started": ["S1"]}'] : [GOAL_FIELDS(), GOAL_JSON]),
      ]
        .filter(Boolean)
        .join('\n')

export const resolveReplyPrompt = () =>
  [
    `Step: the fix is done. Draft the reply for the alert thread, for CS: in one sentence what was wrong, what changed and from when it works, and anything CS or the customer must do now. Plain and short; name the ticket, no other internal ids. Do not post it: ${ownerName()} reads it and sends it from the app.`,
    ANSWER_LAST,
    '{"reply": ""}',
  ].join('\n')

export const ideaTicketPrompt = (ideaPath: string | null = null) =>
  [
    `Step: draft the Linear ticket for this idea. Do not create it: ${ownerName()} reads the draft first.`,
    ...(ideaPath ? [`Write it from the idea document ${ideaPath} when it exists: the goal, why and the proposal for people, and the whole document under the "Agent notes" section, so whoever starts the ticket has every decision.`] : []),
    'Use the default-linear-tickets skill for team, project and labels; write the description for people (short sentences), with an "Agent notes" section at the end for the details.',
    ANSWER_LAST,
    '{"ticket": {"title": "", "description": ""}}',
  ].join('\n')

export const createTicketPrompt = (title: string, description: string) =>
  [
    `Step: create the Linear ticket. ${ownerName()} approved this exact title and description; create it now, once, with the defaults from the default-linear-tickets skill.`,
    `Title: ${title}`,
    `Description:\n${description}`,
    ANSWER_LAST,
    '{"created": "ANCR-1234"}',
  ].join('\n')

const ALERT_FIELDS = () => [
  `Write the findings for ${ownerName()}, who reads the page, not your terminal. Plain words, short sentences, ids and numbers kept.`,
  '- summary: two sentences: what is broken and for whom.',
  '- why: the cause in plain words, as a short chain: what happened first, what that led to, why Anchor reacts the way it does. Name the code (file:line) once.',
  `- actions: what should happen now, one entry each, with who does it (${ownerName()}, CS, the client, the service provider, an engineer): concrete steps with the ids involved, the order, and what to say. Include the one that unblocks the customer today first.`,
  '- evidence: each fact you rely on, with where you saw it: db, logs, code, sentry, slack, linear, bot (taken from a bot or a person without checking it yourself), or other. Prefer facts you checked yourself; check bot claims in the database or logs when you can.',
  '- timeline: the events with UTC times, each saying where it comes from.',
  '- cause: the technical detail behind why, for an engineer.',
  '- checked: what you looked at. notChecked: what you could not check and why.',
  '- confidence: sure only when the database or logs confirm the cause.',
  '- area: where a code fix belongs: "backend" (Go services) or "frontend" (frontend packages and TypeScript services). Leave it empty when it is neither, such as a data repair.',
].join('\n')

const ALERT_JSON =
  '{"alert": {"summary": "", "why": "", "actions": [{"who": "", "text": ""}], "evidence": [{"fact": "", "source": "db"}], "confidence": "sure", "timeline": [{"at": "", "text": ""}], "cause": "", "checked": "", "notChecked": "", "next": "fix", "area": "", "reply": "", "slug": "short-slug"}}'

export interface Access {
  logs: string
  db: string
}

const status = (value: string) => (value === 'ok' ? 'ready' : `not available (${value})`)

export const databaseAccess = (answer: string, tool: string): string =>
  answer !== 'ok'
    ? answer
    : /✔|connected/i.test(tool) && !/fail/i.test(tool)
      ? 'ok'
      : /no mcp server found|not found/i.test(tool)
        ? 'the database answers, but the prod-db tool is not set up on this machine'
        : 'the database answers, but the prod-db tool does not start on this machine'

export const accessText = (access: Access) =>
  [
    'Access checked just before this run:',
    `- Logs: ${status(access.logs)}. Run every gcloud command with --configuration=investigate (production-275007, read only, no login needed).`,
    `- Database: ${status(access.db)}. Use the prod-db tool for the production anchor database, and prod-db-scout, prod-db-cato, prod-db-kyb for those; all read only, no password.`,
    'If something is not available, do not guess around it: say so in "checked" and in your answer.',
  ].join('\n')

export const investigatePrompt = (access = '') =>
  [
    'Step: investigate and assess. First add the :eyes: reaction (eyes) to the top message of the alert thread in the links, so the team sees someone is on it; that is the only thing you write in Slack. Apart from it this step is read only: change no code, no data, no settings, post nothing.',
    ...(access ? [access] : []),
    'Use the investigate skill on the alert in the links (Sentry, logs, the read-only database, recent changes, demo). Then run the speckit-bug-assess skill (Spec Kit’s bug flow, non-interactive: pick the slug yourself) so the assessment lands in .specify/bugs/<slug>/assessment.md in your worktree.',
    ASSESS_BY_HAND,
    `Say plainly how sure you are. Suggest the next step: fix (small and clear), ticket (someone else should take it), idea (it needs a real change), or nothing (not a bug). Draft a short reply for the alert thread; it is only sent if ${ownerName()} clicks Send.`,
    ANSWER_LAST,
    ALERT_FIELDS(),
    ALERT_JSON,
  ].join('\n')

export const fixPrompt = (slug: string) =>
  [
    `Step: fix and test. ${ownerName()} chose to fix it.`,
    `Follow the Spec Kit bug flow for .specify/bugs/${slug}/: run the speckit-bug-fix skill with a failing test first, then the speckit-bug-test skill: reproduce, verify. Commit with the repo's commit format and open a draft pull request. ${NEVER_COMMIT_NOTES}`,
    FIX_BY_HAND,
    ANSWER_LAST,
    'Put in "ticket" the Linear ticket the pull requests are for (the one in their titles).',
    `When you create a Linear bug ticket for it, or the ticket has no steps to reproduce yet: ${BUG_TICKET_FORMAT}`,
    '{"fix": {"pr": "https://github.com/anchor-g/mono/pull/1", "verdict": "verified", "summary": "", "ticket": "ANCR-1"}}',
  ].join('\n')

export const closePrompt = (link: string, tickets: readonly string[]) =>
  [
    `Step: close this alert. ${ownerName()} closed it. Do exactly these two things and nothing else in Slack or Linear:`,
    `1. Look at the reactions on the top message of the alert thread: ${link}. Add the :x: reaction (red X) to it only if it has no red X yet (x or heavy_multiplication_x).`,
    tickets.length > 0 ? `2. Set the state of these Linear tickets to Canceled: ${tickets.join(', ')}. Leave a ticket that is already Done or Canceled as it is.` : '2. There is no Linear ticket to cancel.',
    ANSWER_LAST,
    '{"x": "added" | "already" | "failed", "canceled": ["ANCR-1"], "note": "one line, only when something failed"}',
  ].join('\n')

export const replyPrompt = (text: string, link: string) =>
  [
    `Step: send the reply. ${ownerName()} approved this exact text. Post it once, as a reply in the thread of this Slack message, and nothing else.`,
    `Thread: ${link}`,
    `Text:\n${text}`,
    ANSWER_LAST,
    '{"sent": true}',
  ].join('\n')

export const checkPrompt = (canvasLinks: readonly string[], spec: string, slackLinks: readonly string[]) =>
  [
    'Read only. Change nothing, post nothing.',
    `Compare three sources for one feature and report where they disagree. 1) The design canvas, read fresh with your claude-artifacts tools: ${canvasLinks.join(', ')}. 2) The spec below. 3) ${slackLinks.length > 0 ? `These Slack threads: ${slackLinks.join(', ')}` : 'No Slack threads were given'}.`,
    'A difference is something a developer would build differently depending on the source. Ignore wording.',
    `The spec:\n-----\n${spec}\n-----`,
    ANSWER_LAST,
    '{"check": {"status": "agree", "differences": [{"where": "", "spec": "", "design": "", "suggestion": ""}]}}',
  ].join('\n')

export const alertsPrompt = ({ alerts, escalations }: AlertChannels, sinceHours: number, older: readonly { link: string; title: string }[] = []) =>
  [
    'Read only. Post nothing, react to nothing.',
    `Read the messages of the last ${sinceHours} hours in these Slack channels: ${[...alerts, ...escalations].join(', ')}. Each top-level message is one alert (a Sentry alert, a bot post, or a person asking). Skip messages that are only "resolved" or bot noise about an alert already listed.${escalations.length > 0 ? ` In ${escalations.join(', ')} every top-level message is an escalation, including ones posted by a workflow or a bot.` : ''}`,
    'For each give: the channel, named as above, the message link (permalink), when it was posted (ISO time), a one-line title, the source (sentry, aquaman, person, other), whether the thread says it is handled, and its mark: "done" if the top-level message has a green check reaction (white_check_mark or heavy_check_mark), "declined" if it has a red X reaction (x or heavy_multiplication_x), otherwise "none". Look at the reactions of each top-level message itself; when your Slack tool does not return reactions, open the message by its link to see them.',
    older.length > 0
      ? `Also check each of these older alerts by opening its link, and give its mark the same way (done, declined or none). Do not list them under "alerts":\n${older.map((alert) => `- ${alert.link} (${alert.title})`).join('\n')}`
      : '',
    ANSWER_LAST,
    '{"alerts": [{"channel": "#channel-name", "link": "https://...slack.com/archives/...", "at": "2026-12-05T10:00:00Z", "title": "", "source": "sentry", "handled": false, "mark": "none"}], "checked": [{"link": "https://...", "mark": "declined"}]}',
  ]
    .filter(Boolean)
    .join('\n')

const MAX_STEP_CONTEXT = 8000

export const withStepContext = (prompt: string, label: string, context: unknown): { prompt: string; shown: string } => {
  const text = typeof context === 'string' ? context.trim().slice(0, MAX_STEP_CONTEXT) : ''
  return text ? { prompt: `${prompt}\n\n${ownerName()} adds for this step:\n${text}`, shown: `${label}\n\n${text}` } : { prompt, shown: label }
}

const TICKET_RULE = () =>
  `Every task has a Linear ticket. The first step of your plan is always: find the ticket for this task (from the links given, the pull request title or branch, or a search in Linear); when there is none, create one in the Engineering team, assigned to ${ownerName()}, with those links and a short description of the task. Creating that ticket does not ask first: ${ownerName()} approved it by starting the task.`

const TASK_LIMITS = () => `Never merge a pull request, never force-push a branch you did not create, and never write to production. Reading production logs, metrics and the read-only database is fine. ${READY_WHEN_ASKED()}`

export const taskPlanPrompt = () =>
  [
    'Step: plan. Read only: change nothing, write nothing anywhere.',
    `${ownerName()} gave you a task in the notes, with links. Read the links (Slack threads, pull requests, Linear, Sentry) and find what the task needs that the notes do not say, for example the ticket id behind a pull request.`,
    TICKET_RULE(),
    `Then write a short plan for ${ownerName()} to approve: numbered steps, each one a concrete action you will take. Mark a step "asksFirst" when it writes anything outside this machine (pushing a branch, commenting, posting in Slack, changing Linear); you will stop and ask ${ownerName()} before it. Reading, running tests and dev testing on demo do not ask first.`,
    `List open questions only when you cannot do the task without ${ownerName()}'s answer.`,
    ANSWER_LAST,
    '{"plan": [{"title": "", "detail": "", "asksFirst": false}], "found": {"ticket": "ANCR-1", "pr": "https://github.com/..."}, "questions": [""]}',
  ].join('\n')

const REPORT_SHAPE = () =>
  `{"status": "done" | "waiting" | "blocked", "summary": "what you did and found, in a few sentences", "waitingFor": "the exact thing you ask ${ownerName()} to approve, or the question, when waiting", "options": [{"key": "1", "label": "", "detail": "what this leads to"}], "recommended": "1", "runAsYou": {"cwd": "/absolute/folder/on/your/machine", "command": "the exact shell command", "why": "one line: what it changes"}, "tested": "what you tested and the result", "logs": "what the production logs showed", "prUrl": "", "ticket": ""}\nWhen you wait on a choice between ways to go, give 2 to 4 options and the one you recommend; when you only need a yes, leave options empty.\n${RUN_AS_YOU_RULE()}`

export const taskRunPrompt = (plan: readonly { id: string; title: string; detail: string; asksFirst: boolean }[], edits: string) =>
  [
    `Step: do the task. ${ownerName()} approved this plan:`,
    ...plan.map((step) => `${step.id}. ${step.title}${step.asksFirst ? ` (ask ${ownerName()} first)` : ''}${step.detail ? `: ${step.detail}` : ''}`),
    edits.trim() ? `${ownerName()} adds:\n${edits.trim()}` : '',
    'Creating the Linear ticket for this task does not ask first; put its id in the step line.',
    `Do the steps in order. Each time you finish one, write a line on its own, exactly "[step:ID] a few words" (for example "[step:s1] ANCR-7001"), so ${ownerName()} can follow it in the app.`,
    `Before a step marked "ask ${ownerName()} first", stop: end your answer with status "waiting" and put the exact action you want to take in "waitingFor". When everything is done, end with status "done". When you cannot go on, end with status "blocked" and say why in the summary.`,
    TASK_LIMITS(),
    ANSWER_LAST,
    REPORT_SHAPE(),
  ]
    .filter(Boolean)
    .join('\n')

export const taskContinuePrompt = (approved: string, context: string) =>
  [
    `${ownerName()} said yes to: ${approved}`,
    context.trim() ? `${ownerName()} adds: ${context.trim()}` : '',
    'Do it, then go on with the rest of the plan the same way: step lines as you go, stop before the next step that asks first.',
    TASK_LIMITS(),
    ANSWER_LAST,
    REPORT_SHAPE(),
  ]
    .filter(Boolean)
    .join('\n')

export const sidePrompt = (text: string, earlier: readonly SideTurn[] = []): string =>
  [
    `Side question from ${ownerName()}. A copy (fork) of your session answers it while the main session may still be working; your answer goes to ${ownerName()} only and the main session never sees it.`,
    'Answer from what you already know and from read-only checks: reading files, git log, git diff, git status, gh pr view. Do not change any file, branch or pull request, do not commit or push, do not start agents or long builds, and do not post anywhere.',
    'Answer short and concrete. Lead with the conclusion.',
    ...(earlier.length > 0
      ? ['', `Earlier side questions here, with the answers ${ownerName()} got from copies like you. The main session never saw them; the new question may follow up on them:`, ...earlier.map((turn) => `\n${ownerName()} asked: ${turn.question}\nAnswer: ${turn.answer}`)]
      : []),
    '',
    `Question: ${text}`,
  ].join('\n')

export const prForkPrompt = (pr: { number: number; title: string; headRef: string; baseRef: string }, ticket: string): string =>
  [
    `From now on you are the Claude session of pull request #${pr.number} ("${pr.title}", ${pr.headRef} -> ${pr.baseRef}) in the stack of ${ticket}. You are a copy (fork) of the lead session, so you know the whole feature; the lead keeps working on its own and does not see this conversation.`,
    `${ownerName()} reviews this pull request in the PR review app and talks to you about it here. You run in this pull request's own checkout.`,
    'Rules:',
    '- Change code only in this checkout, on this branch. Never touch the lead\'s build worktree or other branches: the lead and its workers work there.',
    '- Never merge or close a pull request.',
    `- ${MARK_READY_RULE()}`,
    '- When a change here means the branches stacked on it need a rebase, say so; the lead restacks them.',
    'Reply now in two or three lines: which slice this is, what it changes, and what you would look at first in review.',
  ].join('\n')

export const FEATURE_NOTES =
  'Keep feature-notes.md next to spec.md up to date: the decisions and rulings, where the code differs from spec.md, plan.md or tasks.md and why, the stack (slice, branch, pull request), and what is still open. Update it at the end of this step and whenever a ruling changes, and commit it with the spec. It is what a fresh lead reads to take over from you.'

export const withFeatureNotes = (step: string, prompt: string): string => (['plan', 'split', 'launch'].includes(step) ? `${prompt}\n\n${FEATURE_NOTES}` : prompt)

export const takeoverPrompt = (ticket: string | null, specDir: string | null, decided = ''): string =>
  [
    `You are taking over as the lead of ${ticket ?? 'this ticket'} from an earlier Claude session whose conversation grew too long. That session wrote the spec and built the stack; you start fresh in the same worktree.`,
    `Before anything else, read ${specDir ? `${specDir}/` : 'the spec folder\'s '}feature-notes.md, then spec.md, plan.md, tasks.md and work-split.md next to it. Then look at the stack: git log --oneline of each slice branch, and the open pull requests of ${ticket ?? 'the ticket'} (gh pr list --search).`,
    'feature-notes.md holds the rulings made along the way: where it and the spec differ, the notes win. If the notes are missing or thin, say so in your answer and rebuild them from the pull requests, tasks.md and git log before you change anything.',
    ...(decided ? [decided] : []),
    'Then answer the message below.',
  ].join('\n')
