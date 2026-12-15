import { useState } from 'react'
import type { JobView } from '../../api'
import { type DevtestQuestionCard, type DevtestQuestionMark, questionCardsOf, type QuestionReply } from '../../hub/devtestQuestions'
import { parseDevtest } from '../../hub/devtest'
import type { OpenQuestion } from '../../hub/openQuestions'
import type { ChildItem } from '../itemTypes'
import { call, useResource } from '../shell/api'
import { itemLink } from '../shell/routes'
import { NamedTicket } from '../ui/ProjectPath'
import { Btn, Group, Label, Pill, Row, Sheet } from '../ui/kit'
import { OpenQuestions } from './OpenQuestions'
import { useKept } from './store'
import { waitingOn } from './waitingList'

interface Props {
  items: readonly ChildItem[]
  project: string | null
  devtest: JobView | undefined
  jobs: readonly JobView[]
  channel: string | null
  replies: readonly { question: string; reply: QuestionReply | null }[]
  leadQuestions: readonly OpenQuestion[]
  opened: number
  saved: () => Promise<void>
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const Question = ({ card, channel, mark, ask }: { card: DevtestQuestionCard; channel: string | null; mark: (body: Record<string, unknown>) => Promise<void>; ask: () => void }) => {
  const [text, setText] = useKept(`devtest-question:${card.question}`, 'answer', '')
  const [writing, setWriting] = useState(text !== '')
  if (card.state === 'answered') return <Row tone="done" title={card.question} detail={`You: ${card.answer ?? ''}`} />
  if (card.state === 'asked') return <Row tone="waiting" title={card.question} detail={card.reply ? `${card.reply.who}: ${card.reply.text}` : 'Asked in Slack'} />
  const send = async () => {
    await mark({ action: 'answer', text })
    setText('')
  }
  return (
    <Row
      tone="you"
      title={card.question}
      why={
        writing && (
          <div className="sf-waiting-answer">
            <textarea rows={2} value={text} aria-label={`Your answer to: ${card.question}`} placeholder="Your answer goes to the lead, which acts on it and writes it into feature-notes.md" onChange={(event) => setText(event.target.value)} />
            <div className="sf-card-actions">
              <Btn look="ghost" onClick={() => (setText(''), setWriting(false))}>
                Cancel
              </Btn>
              <Btn look="primary" disabled={!text.trim()} busyText="Sending…" onClick={send}>
                Send
              </Btn>
            </div>
          </div>
        )
      }
      actions={
        <>
          {!writing && <Btn onClick={() => setWriting(true)}>Answer…</Btn>}
          <Btn look="ghost" disabled={!channel} title={channel ? `Posts this one question in ${channel}` : 'No Slack channel is set for this project. Set it in Settings first.'} onClick={ask}>
            Ask product
          </Btn>
          <Btn look="ghost" title="Hides it; the lead is told it needs no answer" busyText="Skipping…" onClick={() => mark({ action: 'skip' })}>
            Skip
          </Btn>
        </>
      }
    />
  )
}

// What only you can move: bugs and requests, the dev test's questions and the lead's own questions, in one list.
export const WaitingOnYou = ({ items, project, devtest, jobs, channel, replies, leadQuestions, opened, saved }: Props) => {
  const [closedOpen, setClosedOpen] = useState(false)
  const [asking, setAsking] = useState<string[] | null>(null)
  const path = project && devtest ? `/devtest-questions?ticket=${encodeURIComponent(project)}` : null
  const stored = useResource<{ marks: DevtestQuestionMark[] }>(path)
  const questions = parseDevtest(devtest?.result ?? null)?.questions ?? []
  const cards = devtest ? questionCardsOf(devtest, questions, stored.data?.marks ?? [], jobs, replies) : []
  const list = waitingOn(items, cards, leadQuestions.length)
  const unasked = cards.filter((card) => card.state === 'open').map((card) => card.question)
  const mark = (picked: readonly string[]) => async (body: Record<string, unknown>) => {
    if (!path || !devtest) return
    await call(path, { job: devtest.id, questions: picked, ...body })
    await Promise.all([stored.reload(), saved()])
  }
  if (list.open.length === 0 && list.closed.length === 0 && list.questions.length === 0 && leadQuestions.length === 0) return null
  const row = (child: ChildItem) => <Row key={child.id} tone={child.tone} title={child.ticket ? <NamedTicket id={child.ticket} name={child.title} /> : child.title} href={itemLink(child.id)} pill={<Pill>{child.kind === 'bug' ? 'Bug' : 'Request'}</Pill>} detail={child.next} />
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
      <Group label="Waiting on you">
        {list.open.map(row)}
        {list.questions.map((card) => (
          <Question key={card.question} card={card} channel={channel} mark={mark([card.question])} ask={() => setAsking([card.question])} />
        ))}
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
      <OpenQuestions questions={leadQuestions} list heading={false} saved={saved} opened={opened} />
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
