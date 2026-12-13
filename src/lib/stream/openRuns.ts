// Streams of Claude runs this page holds. Over plain http all tabs share 6 connections, so the event stream steps back
// when a page already holds two.
let open = 0

export const runStreamOpened = (): (() => void) => {
  open += 1
  let closed = false
  return () => {
    if (!closed) open -= 1
    closed = true
  }
}

export const runStreams = (): number => open
