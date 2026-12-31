import { isItemDone } from '../itemDone'
import { type ReactNode, useState, useEffect } from 'react'
import { promoteTask, changeImprovement, investigateAlert, requestJob, changeRollouts, runWorkStep, saveBugHold, startFreshLead, stopWait, updateWork, waitAgainFor, dismissDevtestBug } from '../../api'
import type { JobView, WaitsView, WorkView } from '../../api'
import type { AutomationView } from '../../hub/automation'
import { bugContext } from '../../hub/devtest'
import { lastDevtestOf } from '../../hub/improvements'
import type { Improvement } from '../../hub/improvements'
import type { JobRequest } from '../../hub/jobs'
import { openPage } from '../../lib/pageHistory'
import { openRun, runOfHref } from '../activity/openRun'
import { StopRun } from '../activity/StopRun'
import { timeAgo } from '../../lib/time'
import type { DecisionScope } from '../../work/decisions'
import { designReadOf, type StepName } from '../../work/work'
import type { Finding } from '../itemBug'
import { findingsOf } from '../itemWorld'
import { EMPTY_WORLD } from '../itemWorld'
import type { TimelineRow } from '../itemTimeline'
import type { ItemAction, ItemDetail, NextMove, StackRow, TrackStep } from '../itemTypes'
import { call, useResource } from '../shell/api'
import { openNew } from '../new/openNew'
import { historyLink, itemLink } from '../shell/routes'
import { Btn, Empty, LinkBtn, Loading, NextLine, Pill, Problem, Row, Sheet, showToast, told, Trouble } from '../ui/kit'
import { useFavorites } from '../../hub/useFavorites'
import { favoriteKey } from '../../hub/favorites'
import { personName } from '../handOver'
import { AutopilotHead } from '../AutopilotHead'
import { ProjectSetup } from '../settings/ProjectSetup'
import { DemoCheckAdvice, demoCheckLabel, DemoCheckSheet } from './DemoCheck'
import { Audits, Cards } from './Cards'
import { Chat, type ItemChat } from './Chat'
import { WaitingOnYou } from './WaitingOnYou'
import { CloseSheet } from './CloseSheet'
import { ItemMenu } from './ItemMenu'
import type { MenuEntry } from './menuEntries'
import { BugPrs } from './BugPrs'
import { DocsSheet } from './Docs'
import { changeReview, firstOpenPart, PlanReview } from './PlanReview'
import { openPlanReview } from './planReviewUrl'
import { planReview } from '../../work/planReview'
import { SinceLine } from './SinceLine'
import { HandOver } from './HandOver'
import { ReleaseSheet } from './ReleaseSheet'
import { AlertCard, DraftSheet, FindingCard, IdeaSoFar, TaskPlan } from './Kinds'
import { AlertFacts } from './AlertFacts'
import { lastRun } from './lastRun'
import { AtOnce } from './AtOnce'
import { Machines } from './Machines'
import { PlanAgain, TicketCard } from './ReadingPanel'
import { hasDocs } from './reading'
import { BugStory, TicketSheet } from './BugStory'
import { Report } from './Report'
import { clearNote, Note, noteOf, takesNote, withNote } from './Note'
import { OpenQuestions } from './OpenQuestions'
import { MoveSheet, PlaceCard } from './PlaceAsk'
import { askedByNext, questionCards } from './openQuestion'
import { PartSheet, partName } from './PartSheet'
import { Request } from './Request'
import { DecisionsSheet } from './DecisionsSheet'
import { Sessions } from './Sessions'
import { Stack } from './Stack'
import { Waits } from './Waits'
import { readKept, saveKept } from './store'
import { NOWHERE } from '../projectOf'
import { ProjectPath } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import './item.css'
import { copyText } from '../../lib/copyText'
import { useNames } from '../../hub/useNames'
import { RenameSheet } from '../shell/SideMenu'
import { backOf } from './back'
import { headFacts } from './headFacts'
import { refreshHub } from '../../hub/useHub'
import { useInbox } from '../../hub/useDesk'
import { inboxProjectOf } from '../inboxProject'
import { InboxProjectPage } from './InboxProjectPage'
import { growthText, ticketOfTask } from '../grown'
import { useUntracked } from '../useUntracked'
import { reportUnknownAction } from '../../components/NewVersionWatch'
import { DeployChip } from '../../deploy/DeployChip'
import { e2eOffered } from '../../hub/featureE2e'
import { FeatureE2e, RUN_ROW, useE2eStart } from './FeatureE2e'
import { ownerName } from '../../lib/owner'

const showChoices = () => {
  const card = document.getElementById('task-options')
  if (!card) return
  card.scrollIntoView({ block: 'start', behavior: 'smooth' })
  card.classList.remove('sf-called')
  void card.offsetWidth
  card.classList.add('sf-called')
  const rows = [...card.querySelectorAll('.sf-row')]
  const row = rows.find((candidate) => candidate.textContent?.includes('Recommended')) ?? rows[0]
  row?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
}

interface Answer {
  item: ItemDetail
  finding: Finding | null
  timeline: TimelineRow[]
  chat: ItemChat | null
  earlierAttempts: string[]
}

const KIND = { feature: 'Feature', bug: 'Bug', task: 'Task', idea: 'Idea' } as const

const Track = ({ steps }: { steps: TrackStep[] }) => (
  <ol className="sf-track" aria-label="Stages">
    {steps.map((step) => (
      <li key={step.stage} className={step.state} title={step.note} aria-current={step.state === 'current' ? 'step' : undefined}>
        {step.label}
        {step.state === 'skipped' && <span className="sf-hidden"> (skipped)</span>}
      </li>
    ))}
  </ol>
)

type Open = 'part' | 'decisions' | 'release' | 'close' | 'skip-check' | 'demo-check' | 'run' | 'wait' | 'hold' | 'ticket' | 'rename' | 'rename-ticket' | 'hand-over' | 'not-a-bug' | 'draft' | 'revert' | 'sessions' | 'move' | 'docs' | 'docs-link' | null

const Ask = ({ item, title, note, label, placeholder, initial = '', go, onClose, optional = false }: { item: string; title: string; note: ReactNode; label?: string; placeholder?: string; initial?: string; go: { label: string; run: (text: string) => Promise<unknown> }; onClose: () => void; optional?: boolean }) => {
  const [text, setText] = useState(() => readKept(item, `ask:${title}`) || initial)
  const keep = (next: string) => {
    setText(next)
    saveKept(item, `ask:${title}`, next)
  }
  const [failure, setFailure] = useState<string | null>(null)
  const run = async () => {
    try {
      await go.run(text.trim())
      saveKept(item, `ask:${title}`, '')
      onClose()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <Sheet
      title={title}
      onClose={onClose}
      actions={
        <>
          <Btn
            onClick={() => {
              saveKept(item, `ask:${title}`, '')
              onClose()
            }}
          >
            Cancel
          </Btn>
          <Btn look="primary" disabled={label !== undefined && !optional && !text.trim()} onClick={run}>
            {go.label}
          </Btn>
        </>
      }
    >
      <span className="sf-muted">{note}</span>
      {label && (
        <label className="sf-field">
          <span className="sf-muted">{label}</span>
          <textarea rows={3} value={text} placeholder={placeholder} onChange={(event) => keep(event.target.value)} />
        </label>
      )}
      <Problem>{failure}</Problem>
    </Sheet>
  )
}

const Page = ({ data, reload, show }: { data: Answer; reload: () => Promise<void>; show: string | null }) => {
  const { item, finding, timeline } = data
  const owner = item.kind === 'feature' ? item.ticket : item.project
  const places = usePlaces()
  const place = item.ticket ? places.of(item.ticket, item.project) : item.project ? places.of(item.project) : NOWHERE
  const { nameOf } = useNames()
  const untracked = useUntracked()
  const grownTicket = ticketOfTask(item)
  const growth = grownTicket ? untracked.get(grownTicket) : undefined
  const makeProject = grownTicket
    ? () =>
        must(async () => {
          await promoteTask(item.workId ?? '', grownTicket)
          await refreshHub(true)
          openPage(itemLink(`feature:${grownTicket}`))
        })
    : null
  const title = nameOf(item.ticket, item.title)
  useEffect(() => {
    document.title = `${item.title} · Software Factory`
    return () => void (document.title = 'Software Factory')
  }, [item.title])
  const isProject = owner !== null && (item.kind !== 'feature' || item.tickets.length > 0)
  // A bug tracked by itself keeps its runs under its own ticket.
  const runsUnder = owner && isProject ? owner : item.kind === 'bug' && item.tickets.length > 0 ? item.ticket : null
  const work = useResource<WorkView>(item.workId ? `/work/item?id=${encodeURIComponent(item.workId)}` : null, 4000)
  const jobs = useResource<{ jobs: JobView[] }>(runsUnder ? `/jobs?ticket=${encodeURIComponent(runsUnder)}` : null, 5000)
  const automation = useResource<AutomationView>(isProject && owner ? `/automation?ticket=${encodeURIComponent(owner)}` : null)
  const waits = useResource<WaitsView>('/waits')
  const favorites = useFavorites()
  const [open, setOpen] = useState<Open>(null)
  const [updating, setUpdating] = useState(false)
  const [wide, setWide] = useState(false)
  const [focus, setFocus] = useState(0)
  const [answering, setAnswering] = useState(show === 'question' ? 1 : 0)
  const [revertPr, setRevertPr] = useState('')
  const [part, setPart] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const refresh = async () => void (await Promise.all([reload(), work.reload(), jobs.reload(), automation.reload(), waits.reload()]))
  // For a sheet: it rejects, so the sheet stays open with what you wrote.
  const must = async (what: () => Promise<unknown>): Promise<void> => {
    await what()
    await refresh()
  }
  const run = async (what: () => Promise<unknown>): Promise<boolean> => {
    setFailure(null)
    try {
      await must(what)
      return true
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      return false
    }
  }
  const view = work.data
  const allJobs = jobs.data?.jobs ?? []
  const mustJob = (request: JobRequest) => must(() => requestJob(owner ?? '', request))
  const e2e = useE2eStart({ project: owner ?? '', item: item.id, rows: item.rows, rollouts: automation.data?.rollouts ?? [], jobs: allJobs, act: must })
  const job = (request: JobRequest) => run(() => requestJob(owner ?? '', request))
  const step = (name: StepName, extra: Record<string, unknown> = {}) => run(() => runWorkStep(item.workId ?? '', { step: name, ...extra }))
  const stepWithNote = (name: StepName, first = '') => withNote(item.id, (note) => step(name, { context: [first, note].filter(Boolean).join('\n') }))
  const report = item.kind === 'feature' ? allJobs.findLast((candidate) => candidate.kind === 'devtest' && !candidate.input.scope && candidate.state === 'done') : undefined
  const wait = waits.data?.waits.find((candidate) => candidate.ticket === item.ticket)
  const improvement = item.id.startsWith('task:imp:') ? { project: item.id.split(':')[2], id: item.id.split(':')[3] } : null
  const requests = useResource<{ items: Improvement[] }>(improvement ? `/automation/improvements?ticket=${encodeURIComponent(improvement.project)}` : null)
  const request = requests.data?.items.find((candidate) => candidate.id === improvement?.id)
  const findingOf = (id: string | undefined) => {
    const [, kind, jobId, at] = (id ?? '').split(':')
    const job = kind === 'dt' ? allJobs.find((candidate) => candidate.id === jobId) : undefined
    const entry = job && findingsOf({ ...EMPTY_WORLD, jobs: allJobs }, job)[Number(at)]
    return entry && { job, bug: entry.bug }
  }
  const found = findingOf(item.id)
  const story = found ?? findingOf(item.aliases.find((alias) => alias.startsWith('bug:dt:')))
  const tested = request ? (lastDevtestOf(request.id, allJobs) as JobView | undefined) : undefined
  // A bug without a ticket has no session of its own yet: one conversation answers about all of them.
  const chat: ItemChat | null = data.chat ?? (found && owner ? { via: 'bug', work: null, project: owner, bug: found.bug.title, machine: item.machine, health: null } : null)
  const bug = item.ticket ?? ''
  const alertOf = async () => {
    const stored = await call<{ alerts: { link: string; title: string }[] }>('/work/alerts')
    const made = stored.alerts.find((alert) => alert.title === item.title)
    if (!made) throw new Error('This alert is gone from the list')
    return made
  }

  const toIdea = () =>
    run(async () => {
      const { id } = await call<{ id: string }>('/item/to-idea', { id: item.id, about: finding?.summary ?? request?.detail ?? '' })
      openPage(itemLink(id))
    })

  const perform = (action: ItemAction): unknown => {
    const info = action.data ?? {}
    switch (action.do) {
      case 'open': {
        const run = runOfHref(action.href ?? '')
        if (run) return openRun(run)
        return action.href?.startsWith('http') ? window.open(action.href, '_blank', 'noreferrer') : openPage(action.href ?? '')
      }
      case 'answer':
        return document.querySelector(`#cards-${info.scope} .sf-card, [data-check]`)?.scrollIntoView({ block: 'center' })
      case 'send-answers':
        return step(info.scope === 'plan' ? 'plan' : info.scope === 'idea' ? 'idea-decide' : 'answer', item.kind === 'feature' ? { guided: true } : {})
      case 'continue':
        return step(info.step as StepName, { guided: true })
      case 'start':
        return item.workId ? stepWithNote('investigate') : item.ticket ? withNote(item.id, (note) => job({ kind: 'investigate', subject: bug, input: { bug, ...(note ? { note } : {}) } })) : withNote(item.id, (notes) => run(async () => investigateAlert({ ...(await alertOf()), notes })))
      case 'build':
        if (improvement && request) return job({ kind: 'build', subject: improvement.id, input: { id: improvement.id, title: request.title, detail: request.detail, link: request.link } })
        // Every slice in its own herdr session, on the machine with the most room.
        return run(() => call('/item/build', { id: item.workId, slices: info.slice ? [info.slice] : [] }))
      case 'start-session':
        return run(() => call('/item/start-session', { id: info.work, name: info.name, machine: info.machine }))
      case 'review-plan':
        return view && run(async () => {
          if (planReview(view).state === 'launched') await changeReview(view.id, { do: 'open' })
          openPlanReview(firstOpenPart(view))
        })
      case 'approve-build':
        return run(() => changeReview(item.workId ?? '', { do: 'approve', build: !view?.launch }))
      case 'update-stack':
        return setUpdating(true)
      case 'run-menu':
        return setOpen('run')
      case 'context':
        return setOpen('docs-link')
      case 'report':
        return document.getElementById('report')?.scrollIntoView({ block: 'start' })
      case 'fix':
        return item.workId ? stepWithNote('fix', info.cause ? `Fix this cause: ${info.cause}` : '') : withNote(item.id, (note) => job({ kind: 'fix', subject: bug, input: { bug, ...(note ? { note } : {}), context: [finding?.summary ?? '', info.cause ? `${ownerName()} picked this cause to fix: ${info.cause}` : ''].filter(Boolean).join('\n\n') } }))
      case 'fix-again': {
        const check = allJobs.findLast((candidate) => candidate.kind === 'verify' && candidate.input.pr === info.pr)
        return withNote(item.id, (note) => job({ kind: 'fix', subject: bug, input: { bug, ...(note ? { note } : {}), context: `The fix in pull request #${info.pr} did not solve it on demo: ${String(check?.result?.detail ?? '')}` } }))
      }
      case 'revert':
        setRevertPr(info.pr ?? '')
        return setOpen('revert')
      case 'hand-over':
        return setOpen('hand-over')
      case 'not-a-bug':
        return setOpen('not-a-bug')
      case 'look-into':
        if (improvement && request) return job({ kind: 'research', subject: improvement.id, input: { id: improvement.id, title: request.title, detail: request.detail, link: request.link } })
        return item.workId ? stepWithNote('investigate', info.note ? `Check this first: ${info.note}` : '') : withNote(item.id, (note) => job({ kind: 'investigate', subject: bug, input: { bug, note: [info.note ? `The first look was not sure. Check this first: ${info.note}` : 'The first look was not sure. Look deeper.', note].filter(Boolean).join('\n') } }))
      case 'check': {
        // A tracked fix is watched under its own ticket, which may not be the project it is filed under.
        const project = info.project ?? owner ?? ''
        if (info.rollout) return run(() => changeRollouts(project, 'recheck', [info.rollout]))
        const rollout = automation.data?.rollouts.find((candidate) => String(candidate.number) === info.pr)
        return run(() => requestJob(project, { kind: 'verify', subject: `#${info.pr}`, input: { bugs: bug, pr: info.pr ?? '', ...(info.sha ? { sha: info.sha } : rollout ? { sha: rollout.mergeSha } : {}) } }))
      }
      case 'skip-check':
        if (item.kind === 'feature') return setOpen('skip-check')
        return run(() => call('/item/mark', { id: item.id, skipCheck: true }))
      case 'end-hold':
        return run(() => (item.kind === 'bug' && owner ? saveBugHold(owner, bug, null) : call('/item/mark', { id: item.id, hold: null })))
      case 'close':
        return setOpen('close')
      case 'approve-plan':
        // What you wrote under the plan goes along, also when you approve without a new plan.
        return step('task-run', { context: readKept(`work:${item.workId}`, 'plan-edits') }).then((isStarted) => isStarted && saveKept(`work:${item.workId}`, 'plan-edits', ''))
      case 'go-on':
        return withNote(item.id, (context) => step('task-run', { approve: view?.task?.report?.waitingFor || 'Go ahead with this step', context }))
      case 'run-as-you':
        return (document.getElementById('run-as-you') ?? document.getElementById('task-options'))?.scrollIntoView({ block: 'center' })
      case 'choose':
        return showChoices()
      case 'question':
        return setAnswering((times) => times + 1)
      case 'terminal':
        setPart(info.part ?? '')
        return setOpen('part')
      case 'release':
        return setOpen('release')
      case 'e2e-start':
        return e2e.start()
      case 'read-design':
        return view && step('design', designReadOf(view))
      case 'sync-spec':
        return step('ask', { syncSpec: true })
      case 'keep-spec':
        return run(() => updateWork(item.workId ?? '', { keepSpec: true }))
      case 'cards':
        return step('ask', { text: 'Turn every open point into a decision card for me, each with options and the one you recommend.' })
      case 'draft-ticket':
        return run(async () => {
          if (view?.ideaDecisions.answers.some((answer) => answer.sentAt === null)) throw new Error('Press Write answers first, so the ticket has them')
          await runWorkStep(item.workId ?? '', { step: 'idea-ticket', context: noteOf(item.id) })
          clearNote(item.id)
        })
      case 'to-idea':
        return toIdea()
      case 'review-draft':
        return setOpen('draft')
      case 'ticket':
        return setOpen('ticket')
      case 'retry':
        return info.job ? run(() => call('/agents/retry', { id: info.job })) : view?.step ? step(view.step.name) : undefined
      case 'reply':
        if (info.wait) return setOpen('wait')
        return setFocus((times) => times + 1)
      case 'watch':
        if (info.job) return openRun(`job:${info.job}`)
        return setFocus((times) => times + 1)
      default:
        // A next action this page has no handler for came from a newer build than the one this tab runs.
        return reportUnknownAction()
    }
  }

  const scope: DecisionScope | null = !view ? null : item.kind === 'idea' ? 'idea' : view.planDecisions.questions.length > 0 ? 'plan' : view.questions.length > 0 ? 'clarify' : null
  const unsentIdea = view && item.kind === 'idea' ? view.ideaDecisions.answers.filter((answer) => answer.sentAt === null).length : 0
  const nextOfItem: NextMove = unsentIdea > 0 && item.next.who === 'you' ? { ...item.next, action: { label: `Write answers (${unsentIdea})`, do: 'send-answers', data: { scope: 'idea' } }, more: [] } : item.next
  // After a green dev test of the whole feature: a quiet second action, never the main one, and only your click starts anything.
  const offerE2e = item.kind === 'feature' && isProject && owner !== null && e2eOffered(allJobs, owner)
  const canRelease = item.kind === 'feature' && isProject && owner !== null
  const offers: ItemAction[] = [...(offerE2e ? [{ label: 'Write end-to-end tests', do: 'e2e-start' as const }] : []), ...(canRelease && (item.stage === 'verify' || item.stage === 'close') ? [{ label: 'Open in production…', do: 'release' as const }] : [])]
  const next: NextMove = offers.length > 0 ? { ...nextOfItem, more: [...nextOfItem.more, ...offers] } : nextOfItem
  const pin = item.ticket ? { kind: 'ticket' as const, id: item.ticket } : null
  const isPinned = pin !== null && favorites.items.some((entry) => favoriteKey(entry) === favoriteKey(pin))
  const button = (action: ItemAction, look?: 'primary') =>
    action.do === 'open' && action.href ? (
      <LinkBtn key={action.label} look={look} href={action.href} external={action.href.startsWith('http')}>
        {action.label}
      </LinkBtn>
    ) : (
      <Btn key={action.label} look={look} onClick={() => perform(action)}>
        {action.label}
      </Btn>
    )
  const archived = item.group === 'archived'
  const channel = automation.data?.settings.slackChannel ?? null
  const reading = automation.data?.settings.readChannels.join(', ') ?? ''
  const canLook = item.kind === 'bug' && Boolean(item.ticket || view) && ['understand', 'decide', 'build'].includes(item.stage) && item.next.who !== 'app'
  const entries: (MenuEntry | false | null)[] = [
    item.kind === 'feature' && (isProject || item.workId !== null) && { id: 'run', label: 'Run…', run: () => setOpen('run') },
    item.ticket !== null && { id: 'wait', label: 'Wait for an answer…', run: () => setOpen('wait') },
    item.demoCheck && { id: 'demo-check', label: demoCheckLabel(item.demoCheck), run: () => setOpen('demo-check') },
    item.hold ? { id: 'end-hold', label: 'End the hold', run: () => perform({ label: '', do: 'end-hold' }) } : { id: 'hold', label: 'Hold…', run: () => setOpen('hold') },
    chat?.via === 'lead' && {
      id: 'fresh',
      label: 'Start a new conversation',
      run: () => run(() => startFreshLead(item.workId ?? '')).then((isDone) => isDone && showToast('Claude starts a new conversation with your next message. It gets your decisions, and reads the notes, the spec and the stack first.')),
    },
    item.kind === 'feature' && { id: 'decisions', label: 'Decisions', run: () => setOpen('decisions') },
    { id: 'sessions', label: 'Conversations', run: () => setOpen('sessions') },
    hasDocs(item.ticket, view ?? null) && { id: 'docs', label: 'Docs…', run: () => setOpen('docs') },
    { id: 'history', label: `History (${timeline.length})`, href: historyLink(item.id) },
    Boolean(item.ticket || item.title) && {
      id: 'copy',
      label: 'Copy for Linear',
      run: () => told(() => copyText(`${item.ticket ? `[${item.ticket}](${item.ticketUrl}) ` : ''}${item.title}`).then(() => showToast('Copied for Linear'))),
    },
    canLook && { id: 'look', label: finding ? 'Look into it again' : 'Look into it', run: () => perform({ label: '', do: 'start' }) },
    canLook && !finding && { id: 'fix', label: 'Fix it now', run: () => perform({ label: '', do: 'fix' }) },
    Boolean(view && !item.ticket && view.title === item.title) && { id: 'rename', label: 'Rename…', run: () => setOpen('rename') },
    Boolean(view && item.kind !== 'feature' && !item.ticket) && { id: 'move', label: 'Move to project…', run: () => setOpen('move') },
    makeProject && !growth?.tickets && !growth?.prs && { id: 'make-project', label: `Make it a project (${grownTicket})`, run: makeProject },
    item.ticket !== null && { id: 'rename', label: 'Rename…', run: () => setOpen('rename-ticket') },
    pin && { id: 'pin', label: isPinned ? 'Unpin' : 'Pin', run: () => favorites.toggle(pin) },
    (item.kind === 'bug' || item.kind === 'task') && !archived && { id: 'to-idea', label: 'Turn into an idea', run: toIdea },
    canRelease && { id: 'release', label: 'Open in production…', run: () => setOpen('release') },
    { id: 'close', label: 'Close…', run: () => setOpen('close') },
    {
      id: 'archive',
      label: archived ? 'Bring it back' : 'Archive',
      run: () => run(() => (improvement ? changeImprovement(improvement.project, { id: improvement.id, ignored: !archived }) : call('/item/mark', { id: item.id, archived: !archived }))),
    },
  ]
  const runNow = (request: JobRequest) => async () => {
    setOpen(null)
    await job(request)
  }
  // A task needs no ticket, so its line may start with the project or the machine.
  const inProject = Boolean(place.project && (place.sub || place.project.id !== item.ticket))
  const back = backOf(place, item.ticket)
  const facts = headFacts({ ticketState: item.ticketState, people: item.people, source: item.source, age: item.source && !item.workId && item.updatedAt ? timeAgo(item.updatedAt) : null, machine: item.machine, alsoUnder: item.alsoUnder.map((id) => places.nameOf(id) || id) })
  const jobRow = ({ title, detail, kind }: { title: string; detail: string; kind: JobRequest['kind'] }) => {
    const last = lastRun(allJobs, kind, item.ticket ?? '')
    return <Row title={title} detail={detail} why={last.text} tone={last.running ? 'moving' : undefined} actions={<Btn disabled={last.running} onClick={runNow({ kind, subject: item.ticket ?? '', input: {} })}>Run</Btn>} />
  }
  const partRow = item.rows.find((row) => row.kind === 'slice' && row.id === `slice:${item.workId}:${part}`)
  const dropPart = (needed: boolean) => must(() => updateWork(item.workId ?? '', { dropPart: part, needed }))
  const goOnWith = (row: StackRow) => async () => {
    const text = `${partName(row)} is stuck: ${row.detail}. Its session is ${row.terminal?.name ?? `the one named after ${part}`}. Look at what it left on its branch and go on with it until its pull request is open. If the feature does not need it any more, tell me why.`
    await must(() => call(`/orchestrator/run?ticket=${encodeURIComponent(owner ?? '')}`, { text, queue: true }))
    setOpen(null)
    showToast('Claude on the project got your message')
  }
  const main = (
    <div className="sf-item-main">
      <header className="sf-item-head">
        {back && (
          <a className="sf-back" href={back.href}>
            ‹ {nameOf(place.project?.id ?? null, back.label)}
          </a>
        )}
        <h1>{title}</h1>
        <div className="sf-item-meta" title={facts.more.join('\n')}>
          <Pill tone={item.kind === 'bug' ? 'stopped' : item.kind === 'idea' ? 'done' : undefined}>{KIND[item.kind]}</Pill>
          <span className="sf-muted">
            {item.ticketUrl ? (
              <a href={item.ticketUrl} target="_blank" rel="noreferrer">
                {item.ticket}
              </a>
            ) : (
              (item.ticket ?? (item.kind === 'task' ? '' : 'no ticket yet'))
            )}
            {inProject && !back && place.project && (
              <>
                {item.ticket || item.kind !== 'task' ? ' · in ' : 'in '}
                <ProjectPath place={{ project: { ...place.project, name: nameOf(place.project.id, place.project.name) }, sub: null }} href={itemLink(`feature:${place.project.id}`)} />
              </>
            )}
            {facts.shown.map((part, at) => (at === 0 && !item.ticket && item.kind === 'task' && !(inProject && !back) ? part : ` · ${part}`))}
          </span>
          {isProject && owner && item.kind === 'feature' && <DeployChip project={owner} />}
        </div>
        {isProject && owner && (
          <div className="sf-item-auto">
            <AutopilotHead project={owner} />
          </div>
        )}
        <ItemMenu kind={item.kind} entries={entries.filter((entry): entry is MenuEntry => Boolean(entry))} />
      </header>
      {item.demoCheck && item.stage !== 'close' && item.stage !== 'done' && <DemoCheckAdvice item={item.id} check={item.demoCheck} done={refresh} />}
      <Track steps={item.track} />
      <NextLine
        tone={next.tone}
        text={next.text}
        sub={next.sub}
        action={
          <>
            {next.more.map((action) => button(action))}
            {next.action?.do === 'watch' && next.action.data?.job && <StopRun id={`job:${next.action.data.job}`} onStopped={refresh} />}
            {next.action && button(next.action, 'primary')}
          </>
        }
      />
      {!improvement && takesNote(next) && <Note item={item.id} />}
      <SinceLine item={item.id} rows={timeline} />
      <Trouble error={failure} />
      <Trouble error={item.error} />
      <WaitingOnYou key={owner ?? item.id} items={item.children} todo={item.todo} act={perform} project={owner} devtest={report ?? (tested?.state === 'done' ? tested : undefined)} jobs={allJobs} channel={channel} replies={wait?.questions ?? []} leadQuestions={item.kind === 'feature' ? item.questions : []} opened={answering} saved={refresh} />
      {item.kind === 'feature' && isProject && owner && <FeatureE2e project={owner} jobs={allJobs} merged={item.rows.flatMap((row) => (row.kind === 'pr' && row.status === 'merged' && row.number !== null ? [row.number] : []))} rollouts={automation.data?.rollouts ?? []} tracked={automation.data?.bugs ?? []} act={must} saved={refresh} />}
      {item.kind !== 'feature' && <OpenQuestions questions={questionCards(item.questions, { list: false, asks: askedByNext(next, item.questions) !== null, open: answering > 0 })} list={false} saved={refresh} opened={answering} />}
      {item.place && view && <PlaceCard work={item} place={item.place} done={refresh} />}
      {item.kind === 'bug' && view && <AlertCard work={view} source={item.source} />}
      {finding && <FindingCard finding={finding} ticket={item.workId !== null && item.ticket === null} act={item.stage === 'decide' && item.next.who === 'you' ? perform : undefined} />}
      {view && item.kind === 'bug' && <AlertFacts work={view} act={run} />}
      {wait && wait.state === 'answered' && wait.reply && (
        <section className="sf-card" aria-label="The answer">
          <h3>{wait.questions ? 'Product replied' : `${wait.reply.who} answered`}</h3>
          {wait.questions ? (
            wait.questions.map((entry) => (
              <p key={entry.thread}>
                <span className="sf-muted">{entry.question}</span>
                <br />
                {entry.reply ? `${entry.reply.text} · ${entry.reply.who}` : 'No reply yet'}
              </p>
            ))
          ) : (
            <p>{wait.reply.text}</p>
          )}
          <div className="sf-card-actions">
            <Btn onClick={() => run(() => waitAgainFor(item.ticket ?? '', 7))}>Keep waiting</Btn>
            {chat && (
              <Btn
                onClick={() =>
                  run(async () => {
                    const text = wait.questions
                      ? `Product answered these questions. Add the answers to the plan and the spec:\n\n${wait.questions.filter((entry) => entry.reply).map((entry) => `- ${entry.question}\n  ${entry.reply?.who}: ${entry.reply?.text}`).join('\n')}`
                      : `The answer to "${wait.reason}" from ${wait.reply?.who}: ${wait.reply?.text}\n\nAdd it to the plan.`
                    if (chat.via === 'work') await runWorkStep(chat.work ?? '', { step: 'ask', text, queue: true })
                    else await call(`/orchestrator/run?ticket=${encodeURIComponent(chat.project ?? '')}`, { text, queue: true })
                    await stopWait(item.ticket ?? '')
                  })
                }
              >
                Add to the plan
              </Btn>
            )}
          </div>
        </section>
      )}
      {view && item.kind === 'idea' && <IdeaSoFar work={view} />}
      {view && item.kind === 'feature' && view.understand && item.rows.length === 0 && (
        <section className="sf-card" aria-label="What Claude understood">
          <h3>What Claude understood</h3>
          <p>{view.understand.summary}</p>
        </section>
      )}
      {view && scope && <Cards work={view} scope={scope} send={next.action?.do === 'send-answers' ? { label: next.action.label, run: () => next.action && perform(next.action) } : null} saved={refresh} />}
      {view && item.kind === 'feature' && !view.launch && <Audits work={view} saved={refresh} />}
      {view && item.kind === 'feature' && <PlanReview work={view} unbuilt={item.rows.some((row) => row.kind === 'slice' && !row.added)} saved={refresh} />}
      {growth && makeProject && (growth.tickets > 0 || growth.prs > 0) && (
        <section className="sf-card sf-grown" aria-label="This task grew into a project">
          <div>
            <b>This task grew into a project</b>
            <p className="sf-muted">
              {grownTicket} has {growthText(growth)}. Make it a project to see them here, with this same conversation. Nothing runs and Linear is not changed.
            </p>
          </div>
          <Btn onClick={makeProject}>Make it a project</Btn>
        </section>
      )}
      {view?.kind === 'task' && <TaskPlan work={view} note={item.id} saved={refresh} act={run} closed={isItemDone(item)} rows={item.rows} />}
      {request && improvement && <Request request={request} project={improvement.project} jobs={allJobs} ask={job} act={run} />}
      {story && <BugStory bug={story.bug} job={story.job} />}
      {view?.launch && item.rows.some((row) => row.kind === 'slice' && !row.added) && (
        <>
          <AtOnce work={view} saved={refresh} />
          <Machines />
        </>
      )}
      <BugPrs prs={item.prs} ticket={item.ticket} />
      <Stack item={item} act={perform} updating={updating} setUpdating={setUpdating} />
      {report && owner && <Report job={report} jobs={allJobs} project={owner} saved={refresh} />}
      {tested?.state === 'done' && owner && <Report job={tested} jobs={allJobs} project={owner} title="Test of this request on demo" saved={refresh} />}
      {item.kind === 'bug' && item.ticket && !finding && !item.workId && <TicketCard ticket={item.ticket} work={view} />}
      {isProject && item.kind === 'feature' && item.ticket && <ProjectSetup ticket={item.ticket} />}
    </div>
  )
  return (
    <div className={['sf-item', chat ? '' : 'alone', wide ? 'wide-chat' : ''].filter(Boolean).join(' ')}>
      {main}
      {chat && <Chat key={`${chat.via}:${chat.work}:${chat.bug}:${chat.project}`} chat={chat} ticket={item.ticket} work={view} jobs={allJobs} wide={wide} setWide={setWide} reload={refresh} focus={focus} rows={item.rows} context={found ? bugContext(found.bug, found.job.id) : undefined} />}
      {open === 'close' && <CloseSheet item={item} onClose={() => setOpen(null)} onDone={refresh} openReport={isProject && item.kind === 'feature' ? runNow({ kind: 'done-report', subject: item.ticket ?? '', input: {} }) : null} />}
      {open === 'part' && partRow && (
        <PartSheet
          row={partRow}
          goOn={chat?.via === 'lead' ? goOnWith(partRow) : null}
          answer={(ask, answers) =>
            must(() => call(`/work/answer-part?id=${encodeURIComponent(item.workId ?? '')}`, { part, ask, answers })).then(() => {
              setOpen(null)
              showToast(`Claude on ${partRow.label} got your answer`)
            })
          }
          drop={() =>
            dropPart(false).then(() => {
              setOpen(null)
              showToast(`${partRow.label} left the list`, { label: 'Undo', run: () => dropPart(true) })
            })
          }
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'release' && owner && <ReleaseSheet item={item} project={owner} jobs={allJobs} onClose={() => setOpen(null)} onDone={refresh} />}
      {open === 'move' && <MoveSheet work={item} done={refresh} onClose={() => setOpen(null)} />}
      {(open === 'docs' || open === 'docs-link') && <DocsSheet ticket={item.ticket} work={view ?? null} act={run} focusLink={open === 'docs-link'} onClose={() => setOpen(null)} />}
      {open === 'decisions' && <DecisionsSheet ticket={item.ticket} work={item.workId} onClose={() => setOpen(null)} />}
      {open === 'sessions' && <Sessions item={item} work={view} jobs={allJobs} onClose={() => setOpen(null)} />}
      {open === 'draft' && view && <DraftSheet work={view} onClose={() => setOpen(null)} saved={refresh} />}
      {open === 'run' && (
        <Sheet title="Run…" onClose={() => setOpen(null)} actions={<Btn onClick={() => setOpen(null)}>Cancel</Btn>}>
          <ul className="sf-group">
            {isProject && jobRow({ title: 'Test the feature on demo', detail: 'Claude plans the test, runs it in a browser and writes a report · up to 3 CI runs', kind: 'devtest' })}
            {isProject && item.kind === 'feature' && <Row title={RUN_ROW.title} detail={RUN_ROW.detail} actions={<Btn disabled={e2e.blocked !== null} title={e2e.blocked ?? undefined} onClick={() => e2e.start().then(() => setOpen(null))} busyText="Starting…">Run</Btn>} />}
            {view?.specDir && <Row title="Compare the spec now" detail="with the design and Slack · changes nothing" actions={<Btn onClick={() => (setOpen(null), step('check'))}>Run</Btn>} />}
            {isProject && reading && !view?.specDir && jobRow({ title: 'Compare the spec with Slack', detail: `where the spec and ${reading} disagree · changes nothing`, kind: 'spec-sync' })}
            {isProject && reading && jobRow({ title: 'Look for requests in Slack', detail: `reads ${reading} again · changes nothing`, kind: 'improvements' })}
            {isProject && jobRow({ title: 'What is still open', detail: 'bugs and requests · changes nothing', kind: 'done-report' })}
            {isProject && jobRow({ title: 'Check production', detail: 'do people use it, and does it work · changes nothing', kind: 'monitor' })}
            {view && <PlanAgain work={view} run={(name, extra) => (setOpen(null), step(name, extra))} />}
          </ul>
        </Sheet>
      )}
      {e2e.sheet}
      {open === 'wait' && <Waits ticket={item.ticket ?? ''} wait={wait ?? null} run={must} onClose={() => setOpen(null)} />}
      {open === 'rename-ticket' && item.ticket && <RenameSheet ticket={item.ticket} name={title} linearTitle={item.title} onClose={() => setOpen(null)} />}
      {open === 'rename' && <Ask item={item.id} title="Rename" note="Only its name in this app." label="Name" initial={item.title} go={{ label: 'Rename', run: (title) => must(() => updateWork(item.workId ?? '', { title })) }} onClose={() => setOpen(null)} />}
      {open === 'ticket' && found && <TicketSheet bug={found.bug} job={found.job} fullstack={automation.data?.settings.fullstack ?? null} ask={mustJob} onClose={() => setOpen(null)} />}
      {open === 'skip-check' && (
        <Ask
          item={item.id}
          title="Skip the test on demo"
          note="Verify is marked skipped, not passed, and the feature goes to Close. What you write is kept in its history."
          label="Why (optional)"
          placeholder="Only the backend changed, a user sees nothing new"
          optional
          go={{ label: 'Skip the test on demo', run: (text) => must(() => call('/item/mark', { id: item.id, skipCheck: true, why: text })) }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'demo-check' && item.demoCheck && <DemoCheckSheet item={item.id} project={owner} check={item.demoCheck} onClose={() => setOpen(null)} done={refresh} />}
      {open === 'hold' && (
        <Ask
          item={item.id}
          title="Hold"
          note={item.kind === 'bug' && owner ? 'Another part of this bug is still open. The check on demo tests only this part, and the ticket stays where it is.' : 'The item stays quiet until you end the hold.'}
          label="What it waits for"
          go={{ label: 'Hold', run: (text) => must(() => (item.kind === 'bug' && owner ? saveBugHold(owner, bug, text) : call('/item/mark', { id: item.id, hold: text }))) }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'revert' && <Ask item={item.id} title={`Revert #${revertPr}?`} note="Claude opens a revert as a draft PR. It merges only through the queue, after you approve it." go={{ label: 'Open the revert PR', run: () => mustJob({ kind: 'revert', subject: bug, input: { bug, pr: revertPr, why: 'the bug is still on demo' } }) }} onClose={() => setOpen(null)} />}
      {open === 'hand-over' &&
        (item.ticket && owner && !item.workId ? (
          <Ask
          item={item.id}
            title={`Hand over to ${personName(automation.data?.settings.fullstack ?? 'a teammate')}`}
            note={automation.data?.settings.fullstack ? `Writes outside the app: ${bug} is assigned to them in Linear with this finding, and they get one Slack message from you.` : 'No teammate gets the frontend bugs of this project yet. Choose one on the project page, under Project setup.'}
            label="What they should know"
            initial={finding?.summary ?? ''}
            go={{ label: 'Send and assign', run: (text) => (automation.data?.settings.fullstack ? mustJob({ kind: 'handover', subject: bug, input: { bug, summary: text, to: automation.data.settings.fullstack } }) : Promise.reject(new Error('Choose a teammate on the project page first, under Project setup'))) }}
            onClose={() => setOpen(null)}
          />
        ) : (
          <HandOver item={item} onClose={() => setOpen(null)} onDone={refresh} />
        ))}
      {open === 'not-a-bug' && (
        <Ask
          item={item.id}
          title={improvement ? 'Not now' : 'Not a bug'}
          note={found ? 'It leaves the report. Nothing is written outside the app.' : improvement ? 'The request leaves your lists. Nothing is written in Slack.' : 'It is archived here. To move the ticket or reply in the thread, use Close… instead.'}
          go={{
            label: improvement ? 'Not now' : 'Not a bug',
            run: () => must(() => (found && owner ? dismissDevtestBug(owner, found.job.id, found.bug.title) : improvement ? changeImprovement(improvement.project, { id: improvement.id, ignored: true }) : call('/item/mark', { id: item.id, archived: true }))),
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}

export const ItemPage = ({ id, show = null }: { id: string; show?: string | null }) => {
  const answer = useResource<Answer>(`/item?id=${encodeURIComponent(id)}`, 4000)
  const ticket = answer.error?.includes('does not exist') ? (/^feature:([A-Z][A-Z0-9]*-\d+)$/.exec(id)?.[1] ?? null) : null
  const inbox = useInbox()
  const fromInbox = ticket && inbox ? inboxProjectOf(ticket, inbox) : null
  if (answer.data) return <Page key={answer.data.item.workId ?? answer.data.item.id} data={answer.data} reload={answer.reload} show={show} />
  if (fromInbox) return <InboxProjectPage project={fromInbox} />
  return (
    <div className="sf-page">
      {answer.error ? (
        ticket ? (
          <Empty title={`${ticket} is not here yet`}>
            <p>Start it with Claude, or track it when you already work on it: its sub-tickets and your pull requests are found by themselves.</p>
            <div className="sf-empty-actions">
              <Btn onClick={() => openNew('feature', { ticket, track: false })}>Start it…</Btn>
              <Btn onClick={() => openNew('feature', { ticket, track: true })}>Track it…</Btn>
            </div>
          </Empty>
        ) : (
          <Trouble title="This item could not be opened." error={answer.error} />
        )
      ) : (
        <Loading />
      )}
    </div>
  )
}

