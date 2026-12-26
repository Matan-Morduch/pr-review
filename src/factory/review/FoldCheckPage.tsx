import { openPage } from '../../lib/pageHistory'
import { call, useResource } from '../shell/api'
import { placeLink, prLink } from '../shell/routes'
import { Btn, Empty, LinkBtn, Loading, showToast, Title, Trouble } from '../ui/kit'
import type { FoldedStep } from './foldAudit'
import './foldCheck.css'

interface Answer {
  audit: (FoldedStep & { id: string; why: string }) | null
}

const SIGN = { add: '+', del: '-', ctx: ' ' } as const
const inbox = placeLink('inbox')

export const FoldCheckPage = () => {
  const { data, error } = useResource<Answer>('/fold-audit')
  const audit = data?.audit
  if (!audit)
    return (
      <div className="sf-page">
        <Title title="Check a folded step" />
        {error ? <Trouble error={error} /> : data ? <Empty title="Nothing to check">Once a day one folded step comes to the Inbox. <a href={inbox}>Back to the Inbox</a></Empty> : <Loading />}
      </div>
    )
  const [repo, number] = audit.pr.split('#')
  const answer = async (verdict: 'fine' | 'logic') => {
    try {
      await call('/fold-audit', { id: audit.id, verdict })
      showToast(verdict === 'fine' ? 'Thanks, it counts in Activity › This week.' : 'That kind of step stays open now. Settings › Review turns folding it on again.')
      openPage(inbox)
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (
    <div className="sf-page">
      <Title title="Check a folded step" sub={<><a href={prLink(repo, Number(number))}>#{number}</a> · {audit.title}</>} />
      <section className="sf-card fold-check">
        <b>Is it right that no logic changed here?</b>
        <p>
          {audit.why}. {audit.note}.
        </p>
        <div className="sf-sheet-actions">
          <LinkBtn look="ghost" href={inbox}>
            Later
          </LinkBtn>
          <Btn onClick={() => answer('logic')} title="No step of this kind folds until you turn it on again">
            It changed logic
          </Btn>
          <Btn look="primary" onClick={() => answer('fine')}>
            Yes, no logic changed
          </Btn>
        </div>
      </section>
      {audit.files.map((file) => (
        <section key={file.path} className="sf-card fold-file" aria-label={file.path}>
          <header>{file.path}</header>
          <pre>
            {file.lines.map((line, at) => (
              <div key={at} className={`fold-${line.kind}`}>
                <span className="fold-no">{line.no}</span>
                <span className="fold-sign">{SIGN[line.kind]}</span>
                {line.text || ' '}
              </div>
            ))}
          </pre>
        </section>
      ))}
    </div>
  )
}
