import { type KeyboardEvent, useRef, useState } from 'react'
import type { JobView } from '../../api'
import { answersToSend, type DevtestQuestionCard, type DevtestQuestionMark, draftsOf, questionCardsOf, type QuestionReply } from '../../hub/devtestQuestions'
import { parseDevtest } from '../../hub/devtest'
import { isSettled, settledWords } from '../../hub/testSettled'
import { isTesting } from '../itemWorld'
import type { PrStateName } from '../outsidePrs'
import type { OpenQuestion } from '../../hub/openQuestions'
import type { ChildItem, ItemAction, TodoRow } from '../itemTypes'
import { call, useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { NamedTicket } from '../ui/ProjectPath'
import { Btn, Group, LinkBtn, Label, Pill, Row, Sheet, told } from '../ui/kit'
import { OpenQuestions } from './OpenQuestions'
import { useKept } from './store'
import { type Step, waitingOn } from './waitingList'

interface Props {
  items: readonly ChildItem[]
  // The steps of the feature that wait on you, in the order of the Next card.
  todo: readonly TodoRow[]
  act: (action: ItemAction) => unknown
  project: string | null
  devtest: JobView | undefined
  jobs: readonly JobView[]
  channel: string | null
  replies: readonly { question: string; reply: QuestionReply | null }[]
  leadQuestions: readonly OpenQuestion[]
  opened: number
  saved: () => Promise<void>
}

// A long stack must not push the rest of the page away.
const SHOWN = 8

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const sendKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => event.key === 'Enter' && (event.metaKey || event.ctrlKey)

interface QuestionProps {
  card: DevtestQuestionCard
  // Where its fix is, once Claude on the project named one.
  fix: string | null
  channel: string | null
  writing: boolean
  draft: string
  write: (text: string) => void
  open: () => void
  drop: () => void
  sendAll: () => void
  mark: (body: Record<string, unknown>) => Promise<void>
  ask: () => void
}

const Question = ({ card, fix, channel, writing, draft, write, open, drop, sendAll, mark, ask }: QuestionProps) => {
  if (card.state === 'answered') return <Row tone="done" title={card.question} detail={[`You: ${card.answer ?? ''}`, fix].filter(Boolean).join(' · ')} />
  if (card.state === 'settled') return <Row tone={card.pr ? 'moving' : 'done'} title={card.question} detail={fix ?? ''} />
  if (card.state === 'asked') return <Row tone="waiting" title={card.question} detail={card.reply ? `${card.reply.who}: ${card.reply.text}` : 'Asked in Slack'} />
  return (
    <Row
      tone="you"
      title={card.question}
      why={
        <div className="sf-waiting-answer">
          {writing && (
            <textarea
              rows={2}
              value={draft}
              aria-label={`Your answer to: ${card.question}`}
              placeholder="Claude gets your answers together, acts on them and keeps them in the notes of the feature"
              onChange={(event) => write(event.target.value)}
              onKeyDown={(event) => {
                if (!sendKeys(event)) return
                event.preventDefault()
                sendAll()
              }}
            />
          )}
          <div className="sf-card-actions">
            {writing ? (
              <Btn look="ghost" title="Drops this answer" onClick={drop}>
                Cancel
              </Btn>
            ) : (
              <Btn onClick={open}>Answer…</Btn>
            )}
            <Btn look="ghost" disabled={!channel} title={channel ? `Posts this one question in ${channel}` : 'No Slack channel is set for this project. Choose one on the project page first.'} onClick={ask}>
              Ask product
            </Btn>
            <Btn look="ghost" title="Hides it. Claude is not told, and nothing changes." busyText="Saving…" onClick={() => mark({ action: 'skip' })}>
              Skip
            </Btn>
          </div>
        </div>
      }
    />
  )
}

// What only you can move, in one list: the lead's questions, then every step, bug, request and question of the test, in the order of the Next card.
export const WaitingOnYou = ({ items, todo, act, project, devtest, jobs, channel, replies, leadQuestions, opened, saved }: Props) => {
  const [closedOpen, setClosedOpen] = useState(false)
  const [allOpen, setAllOpen] = useState(false)
  const [asking, setAsking] = useState<string[] | null>(null)
  const path = project && devtest ? `/devtest-questions?ticket=${encodeURIComponent(project)}` : null
  const stored = useResource<{ marks: DevtestQuestionMark[]; prs: Record<string, PrStateName> }>(path)
  const questions = parseDevtest(devtest?.result ?? null)?.questions ?? []
  const stateOf = (pr: number) => stored.data?.prs[pr] ?? null
  const all = devtest ? questionCardsOf(devtest, questions, stored.data?.marks ?? [], jobs, replies) : []
  const cards = all.map((card) => (card.state === 'settled' && !isSettled(card, stateOf) ? { ...card, state: 'open' as const } : card))
  const fixOf = (card: DevtestQuestionCard) => (card.pr || card.note ? settledWords(card, stateOf, isTesting(jobs, project ?? '')) : null)
  const list = waitingOn(items, cards, leadQuestions.length, todo)
  const unasked = cards.filter((card) => card.state === 'open').map((card) => card.question)
  const [kept, setKept] = useKept(`devtest-answers:${project ?? ''}`, 'drafts', '')
  const [writing, setWriting] = useState<ReadonlySet<string>>(new Set())
  const sending = useRef(false)
  const drafts = draftsOf(kept)
  const keepDrafts = (next: Record<string, string>) => setKept(Object.keys(next).length > 0 ? JSON.stringify(next) : '')
  const withoutDrafts = (questions: readonly string[]) => Object.fromEntries(Object.entries(draftsOf(kept)).filter(([question]) => !questions.includes(question)))
  const close = (questions: readonly string[]) => {
    keepDrafts(withoutDrafts(questions))
    setWriting((open) => new Set([...open].filter((question) => !questions.includes(question))))
  }
  const toSend = answersToSend(drafts, unasked)
  const sendAll = async () => {
    if (!path || !devtest || toSend.length === 0 || sending.current) return
    sending.current = true
    try {
      await call(path, { job: devtest.id, action: 'answer', answers: toSend.map((pair) => ({ question: pair.question, text: pair.answer })) })
      close(toSend.map((pair) => pair.question))
      await Promise.all([stored.reload(), saved()])
    } finally {
      sending.current = false
    }
  }
  const mark = (picked: readonly string[]) => async (body: Record<string, unknown>) => {
    if (!path || !devtest) return
    await call(path, { job: devtest.id, questions: picked, ...body })
    await Promise.all([stored.reload(), saved()])
  }
  const elsewhere = list.others.length + list.told.length
  if (list.count === 0 && elsewhere === 0 && list.closed.length === 0) return null
  const row = (child: ChildItem) => <Row key={child.id} tone={child.tone} title={child.ticket ? <NamedTicket id={child.ticket} name={child.title} /> : child.title} href={itemLink(child.id)} pill={<Pill>{child.kind === 'bug' ? 'Bug' : 'Request'}</Pill>} detail={child.next} />
  const step = ({ title, detail, tone, action }: Step) => (
    <Row
      key={`step:${title}`}
      tone={tone}
      title={title}
      detail={detail}
      actions={action && (action.do === 'open' && action.href ? <LinkBtn href={action.href} external={action.href.startsWith('http')}>{action.label}</LinkBtn> : <Btn onClick={() => act(action)}>{action.label}</Btn>)}
    />
  )
  const question = (card: DevtestQuestionCard) => (
    <Question
      key={card.question}
      card={card}
      fix={fixOf(card)}
      channel={channel}
      writing={writing.has(card.question) || card.question in drafts}
      draft={drafts[card.question] ?? ''}
      write={(text) => keepDrafts({ ...drafts, [card.question]: text })}
      open={() => setWriting((open) => new Set(open).add(card.question))}
      drop={() => close([card.question])}
      sendAll={() => told(sendAll)}
      mark={mark([card.question])}
      ask={() => setAsking([card.question])}
    />
  )
  return (
    <section id="waiting-on-you" className="sf-item-part" aria-label="Waiting on you">
      <div className="sf-section-head">
        <Label>Waiting on you · {list.count === 0 ? 'nothing now' : list.count}</Label>
        {unasked.length > 1 && channel && (
          <div className="sf-right">
            <Btn look="ghost" onClick={() => setAsking(unasked)}>
              Ask product all {unasked.length}…
            </Btn>
          </div>
        )}
      </div>
      <OpenQuestions questions={leadQuestions} list heading={false} saved={saved} opened={opened} />
      {list.lines.length > 0 && (
        <Group label="Waiting on you">
          {(allOpen ? list.lines : list.lines.slice(0, SHOWN)).map((line) => ('child' in line ? row(line.child) : 'card' in line ? question(line.card) : step(line.step)))}
          {list.lines.length > SHOWN && (
            <Row
              tone="you"
              title={allOpen ? 'All are shown' : `${list.lines.length - SHOWN} more`}
              actions={
                <Btn look="ghost" aria-expanded={allOpen} aria-label={allOpen ? 'Show fewer steps that wait on you' : 'Show every step that waits on you'} onClick={() => setAllOpen(!allOpen)}>
                  {allOpen ? 'Hide' : 'Show'}
                </Btn>
              }
            />
          )}
        </Group>
      )}
      {toSend.length > 0 && (
        <div className="sf-waiting-send" role="region" aria-label="Your answers">
          <span className="sf-muted">One message to Claude with every answer</span>
          <Btn look="ghost" title="Drops every answer you wrote here" onClick={() => close(Object.keys(drafts))}>
            Discard
          </Btn>
          <Btn look="primary" busyText="Sending…" title="⌘Enter in any answer sends them all" onClick={sendAll}>
            Send {plural(toSend.length, 'answer')}
          </Btn>
        </div>
      )}
      {elsewhere > 0 && <Label>Not waiting on you · {elsewhere}</Label>}
      {elsewhere + list.closed.length > 0 && (
        <Group label="Not waiting on you">
          {list.others.map(row)}
          {list.told.map(question)}
          {list.closed.length > 0 && (
            <Row
              tone="done"
              title={`${list.closed.length} closed`}
              actions={
                <Btn look="ghost" aria-expanded={closedOpen} aria-label={`${closedOpen ? 'Hide' : 'Show'} the closed bugs and requests`} onClick={() => setClosedOpen(!closedOpen)}>
                  {closedOpen ? 'Hide' : 'Show'}
                </Btn>
              }
            />
          )}
          {closedOpen && list.closed.map(row)}
        </Group>
      )}
      {asking && (
        <Sheet
          title={asking.length === 1 ? 'Ask product in Slack?' : `Ask product ${plural(asking.length, 'question')} in Slack?`}
          onClose={() => setAsking(null)}
          actions={
            <>
              <Btn onClick={() => setAsking(null)}>Cancel</Btn>
              <Btn look="primary" busyText="Posting…" onClick={() => mark(asking)({ action: 'ask' }).then(() => setAsking(null))}>
                Post
              </Btn>
            </>
          }
        >
          <span className="sf-muted">Posted as you in {channel}, one thread per question. A reply shows under the question.</span>
          <ol>
            {asking.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </Sheet>
      )}
    </section>
  )
}
