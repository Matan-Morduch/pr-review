import { Fragment } from 'react'

const LONG = 18

// A long name in code breaks between its words, not in the middle of one. A short one goes to the next line whole.
export const CodeName = ({ text }: { text: string }) =>
  text.split(/(?<= )/).flatMap((part) => (part.length > LONG ? part.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[./_])/) : [part])).map((word, position) => (
    <Fragment key={position}>
      {position > 0 && <wbr />}
      {word}
    </Fragment>
  ))
