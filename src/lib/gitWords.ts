const MISSING_REF = /(?:invalid reference|couldn't find remote ref|unknown revision or path not in the working tree|not a valid object name):?\s+'?([^\s':]+)/i
const GIT_FAILURE = /^(?:[\w.@-]+: )?(?:fatal|error): (.+)$/i

// A git error line is for git people; the page says what it means.
export const plainFailure = (text: string): string => {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const missing = lines.map((line) => MISSING_REF.exec(line)).find((found) => found !== null)
  if (missing) return `The branch ${missing[1].replace(/^refs\/(heads|remotes\/origin)\//, '')} is not on this machine yet. Try again: the app fetches it now.`
  const failed = lines.map((line) => GIT_FAILURE.exec(line)).find((found) => found !== null)
  return failed ? `Git on the machine could not do it: ${failed[1]}` : text
}
