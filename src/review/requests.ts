const REQUEST_LINE = /^[ \t>*-]*`?REVIEW-REQUEST:`?[ \t]*(.+?)[ \t]*$/gm

export interface AnswerWithRequests {
  text: string
  requests: string[]
}

export const splitRequests = (answer: string): AnswerWithRequests => {
  const requests = [...answer.matchAll(REQUEST_LINE)].map((match) => match[1].replace(/^\*+|\*+$/g, '').trim()).filter((request) => request.length > 0)
  if (requests.length === 0) return { text: answer, requests }
  const text = answer
    .replace(REQUEST_LINE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, requests }
}
