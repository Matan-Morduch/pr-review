// ssh says a dropped connection in its own words; the reader only needs to know the machine let go.
const DROPPED = /exited with code 255|client_loop: send disconnect|Broken pipe|Connection reset by peer|Connection closed by remote host/i

export const inPlainWords = (line: string): string => {
  if (!DROPPED.test(line)) return line
  const host = /Claude on (.+?) exited/.exec(line)?.[1]
  return `the connection to ${host ?? 'the machine'} broke before Claude finished`
}
