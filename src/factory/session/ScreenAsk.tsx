import { choiceKind, type ScreenAsk as Asked } from '../../hub/terminals'
import { Btn } from '../ui/kit'

const WORDS_OF_YES = 'Yes, this once'

// What Claude may not do without you, whole, and its own choices as buttons. Nothing is chosen before your click.
export const ScreenAsk = ({ screen, choose }: { screen: Asked; choose: (choice: number) => Promise<unknown> }) => {
  const choices = screen.choices.map((label, at) => ({ label, at, kind: choiceKind(label) }))
  const more = choices.filter((choice) => choice.kind === 'more')
  return (
    <section className="ss-ask" aria-label="Claude asks">
      {screen.wanted ? (
        <>
          <b>{screen.wanted.tool === 'Bash' ? 'Claude wants to run this command:' : `Claude wants to use ${screen.wanted.tool}:`}</b>
          <pre className="sf-code ss-screen">{screen.wanted.text}</pre>
        </>
      ) : (
        <pre className="sf-code ss-screen">{screen.text}</pre>
      )}
      {choices.length === 0 && (
        <p className="sf-muted">
          {screen.isCut ? 'Only a part of it can be read from here. ' : ''}
          {screen.kind === 'question' ? 'Answer in your own words.' : 'The app cannot read the choices for sure, so it offers none. Write what Claude should do.'}
        </p>
      )}
      {choices.length > 0 && (
        <div className="ss-choices" role="group" aria-label="Your answer">
          {choices
            .filter((choice) => choice.kind !== 'more' && choice.kind !== 'text')
            .map(({ label, at }) => (
              <Btn key={at} busyText="Sending…" onClick={() => choose(at)}>
                {label === 'Yes' ? WORDS_OF_YES : label}
              </Btn>
            ))}
        </div>
      )}
      {more.length > 0 && (
        <details>
          <summary>Answers that allow more than this</summary>
          <div className="ss-choices">
            {more.map(({ label, at }) => (
              <Btn key={at} look="danger" busyText="Sending…" onClick={() => choose(at)}>
                {label}
              </Btn>
            ))}
          </div>
        </details>
      )}
    </section>
  )
}
