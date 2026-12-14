import { Fragment } from 'react'

// A word that does not fit goes to the next line whole. One that is longer than a line breaks between its parts, as in Request.|Validate.
export const CodeName = ({ text }: { text: string }) =>
  text.split(' ').map((word, position) => (
    <Fragment key={position}>
      {position > 0 && ' '}
      <span className="code-word">
        {word.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[./_])/).map((part, at) => (
          <Fragment key={at}>
            {at > 0 && <wbr />}
            {part}
          </Fragment>
        ))}
      </span>
    </Fragment>
  ))
