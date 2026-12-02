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
  const added = requests.length === 1 ? `**Added to your next review:** ${requests[0]}` : ['**Added to your next review:**', ...requests.map((request) => `- ${request}`)].join('\n')
  return { text: text ? `${text}\n\n${added}` : added, requests }
}

export const requestFromThread = (lastAnswer: string): string =>
  `Do what we agreed in my question on this line:\n${lastAnswer.trim().slice(0, 1200)}`
