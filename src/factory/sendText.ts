import type { Doing } from './autopilotWork'

export const handoverMessage = (bug: string, finding: string, person: string, url: string): string => {
  const summary = finding.trim()
  return [`Hi ${person.split(' ')[0]}, can you take ${bug}? It is a frontend bug.`, summary ? `What I found: ${summary}` : '', url || bug].filter(Boolean).join('\n\n')
}

export interface SendText {
  // Where it goes: "Slack direct message to Dana Frontend".
  where: string
  text: string
  // Set when Claude still writes the final words.
  note?: string
}

export const sendTextOf = (doing: Doing): SendText => {
  if (doing.type === 'comment') return { where: `Comment on ${doing.ticket} in Linear`, text: doing.body }
  if (doing.type !== 'job') return { where: 'Linear', text: '' }
  const { kind, subject, input } = doing.request
  if (kind === 'handover')
    return input.message
      ? { where: `Slack direct message${input.to ? ` to ${input.to}` : ''}, and the finding as a comment on ${subject}`, text: input.message }
      : { where: `Slack direct message, and a comment on ${subject}`, text: input.summary ?? '', note: 'Claude writes the message from this finding when it goes out.' }
  const details = [input.title, input.detail ?? input.details ?? input.context].filter(Boolean).join('\n\n')
  return { where: `New ticket in Linear: ${input.title ?? subject}`, text: details, note: 'Claude writes the ticket from this when it goes out.' }
}
