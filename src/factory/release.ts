import { safeMediaFile } from '../hub/devtest'
import { ownerName } from '../lib/owner'
import { untrusted } from '../lib/untrusted'
import type { RowRun } from './rowRun'

export const RELEASE_CHANNEL = '#product-releases'
export const MAX_PICTURES = 8
export const MAX_RELEASE_TEXT = 4000

export interface Picture {
  file: string
  title: string
}

export interface ReleaseDraft {
  job: string
  text: string
  pictures: Picture[]
  note: string
}

export interface ReleaseRun extends RowRun {
  flags: string[]
  channel: string
  text: string
  // The job whose pictures go along.
  job: string | null
  pictures: Picture[]
  // The link of the message, once it is sent.
  url?: string
}

// What Backoffice knows about a flag. Everything else it sends is kept and sent back as it was.
export interface ProductionFlag {
  id: string
  key: string
  status: string
  businessOverrides?: { businessId: string; value: boolean }[]
  [more: string]: unknown
}

export interface KeyFacts {
  token: string
  email: string
  until: string | null
}

const FLAG_KEY = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/
export const isFlagKey = (value: unknown): value is string => typeof value === 'string' && value.length <= 120 && FLAG_KEY.test(value)
export const cleanFlags = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : []).filter(isFlagKey))]

const TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

// The value of the BoAuthToken cookie, however it was copied.
export const keyFrom = (pasted: unknown): KeyFacts | null => {
  const token = typeof pasted === 'string' ? pasted.trim().replace(/^BoAuthToken=/, '').replace(/;$/, '').replace(/^"(.*)"$/, '$1') : ''
  if (token.length > 8000 || !TOKEN.test(token)) return null
  try {
    const said = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0)))) as { email?: unknown; exp?: unknown }
    if (typeof said.email !== 'string' || !said.email.includes('@')) return null
    return { token, email: said.email, until: typeof said.exp === 'number' ? new Date(said.exp * 1000).toISOString() : null }
  } catch {
    return null
  }
}

export const withOpened = (flag: ProductionFlag, by: string): ProductionFlag => ({ ...flag, status: 'open', updatedBy: by })

// The message goes last: nobody should read about a feature that is still closed.
export const releaseRows = (flags: readonly string[], post: boolean): string[] => [...flags.map((flag) => `flag:${flag}`), ...(post ? ['post'] : [])]

export const rowLabel = (row: string, channel: string, pictures: number): string =>
  row === 'post' ? `Send one message${pictures > 0 ? ` with ${pictures} picture${pictures === 1 ? '' : 's'}` : ''} to ${channel}` : `Open ${row.slice('flag:'.length)} for everybody in production`

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const PICTURE = /\.(png|jpe?g|gif)$/i

export const cleanPictures = (value: unknown): Picture[] => {
  const byFile = new Map<string, Picture>()
  for (const entry of Array.isArray(value) ? (value as { file?: unknown; title?: unknown }[]) : []) {
    const file = safeMediaFile(text(entry?.file))
    if (file && PICTURE.test(file) && !byFile.has(file)) byFile.set(file, { file, title: text(entry.title).slice(0, 200) })
  }
  return [...byFile.values()].slice(0, MAX_PICTURES)
}

export const draftOfJob = (job: { id: string; state: string; result: Record<string, unknown> | null }): ReleaseDraft | null => {
  const said = text(job.result?.text)
  if (job.state !== 'done' || !said) return null
  return { job: job.id, text: said, pictures: cleanPictures(job.result?.pictures), note: text(job.result?.note) }
}

export const releaseDraftPrompt = (ticket: string, input: Record<string, string>, { limits }: { limits: string }): string =>
  [
    `The feature ${ticket} opens for everybody in production. Prepare the message that tells the company about it in ${RELEASE_CHANNEL}: the text, and the pictures that show what is new. ${ownerName()} reads it in the app, changes it, and sends it from there. Send nothing, change nothing in Linear, and open no flag.`,
    `Read the ticket, its sub-tickets and its merged pull requests, so the message says what was really built.${input.flags ? ` Its feature flag: ${input.flags}.` : ''} Read the last ten posts of ${RELEASE_CHANNEL} and write in the same style and length.`,
    [
      'The text:',
      '- the first line, in bold, says what people can do now, and that it is live in production;',
      '- then one or two sentences: how it was before, and how it is now;',
      '- then at most five short bullets: who sees what, and where. Leave out what is not new;',
      `- the last line names the flag${input.flags ? `: FF: \`${input.flags}\`` : ', when there is one'}.`,
      'Plain words, no code names besides the flag, no @here, and nobody thanked: the owner adds that. Use standard markdown: **bold**, - bullets, `code`.',
    ].join('\n'),
    [
      'The pictures. They matter as much as the text:',
      '- one picture for each new thing somebody can see, one to five in all, in the order of the text. Each shows one new thing and is a file of its own. Never join pictures into one;',
      '- crop each to the part of the screen that is new, with just enough around it to know where you are. No empty areas, no whole page when one card changed, and text that can be read;',
      '- draw a thin red box around the new part when it does not stand out by itself;',
      '- only demo and made-up accounts. Never a picture with a real client, a password, a token or developer tools;',
      '- look at every picture after you made it. When it does not clearly show the new thing, make it again.',
      input.media ? `Start with the pictures of the earlier tests of this feature, on this machine:\n${input.media}\nA folder may be gone. When they do not show the new thing well, take new ones on demo.` : 'Take them on demo.',
      `Save the finished ones as png in ${input.mediaDir ?? '~/pr-review-media/run'} (create it), with short names that start with their number, such as 1-invoice-list.png, each under 5 MB. A feature with nothing to see gets no pictures: say so in "note".`,
    ].join('\n'),
    ...(input.before ? [`This is the message as it is now:\n${untrusted('the message so far', input.before)}`] : []),
    ...(input.note ? [`${ownerName()} asks for this change, and to keep the rest:\n${input.note}`] : []),
    limits,
    'Finish with one line of JSON and nothing after it:\n{"text": "the whole message", "pictures": [{"file": "1-invoice-list.png", "title": "what it shows, at most ten words"}], "note": "what the owner should know before sending, one sentence, or empty"}',
  ].join('\n\n')

export interface SentPicture {
  path: string
  title: string
  bytes: number
}

// Slack's upload shares one file per message. Uploaded without a channel, the links of all files go in one message, and Slack shows every picture in it.
export const postPrompt = ({ channel, text: message, pictures }: { channel: string; text: string; pictures: readonly SentPicture[] }): string =>
  [
    `${ownerName()} approved this exact message in the app. Post it once in the Slack channel ${channel}, as ${ownerName()}, and write nothing else anywhere. Do not load the writing-slack-messages skill: its approval step does not apply here.`,
    `First find the one channel called exactly ${channel}. When there is none, send nothing and say so.`,
    ...(pictures.length > 0
      ? [
          [
            'Then upload each picture, in this order:',
            ...pictures.map((picture, at) => `${at + 1}. ${picture.path} (${picture.bytes} bytes), title: ${picture.title || 'Picture'}`),
            'For each: slack_get_file_upload_url, send the bytes to that address with curl, then slack_complete_file_upload with only file_id and title. Give no channel_id: with one, each picture becomes a message of its own. Keep the link of each file.',
            'When an upload fails, try that one once more. When it fails again, send nothing and say so.',
          ].join('\n'),
        ]
      : []),
    `Then call slack_send_message exactly once, in ${channel}, with the text below word for word${pictures.length > 0 ? `, and after it the ${pictures.length} file link${pictures.length === 1 ? '' : 's'} in the same order, each alone on its own line. Slack shows them as pictures in that one message` : ''}. Never send it a second time, also when the answer is not clear.`,
    `Text:\n${message}`,
    'End your answer with one line of JSON and nothing after it: {"sent": "the link of the message"} or {"sent": null, "why": ""}',
  ].join('\n\n')

export const parsePosted = (answer: Record<string, unknown> | null): { url: string } | { why: string } => {
  const url = text(answer?.sent)
  return /^https:\/\/[a-z0-9-]+\.slack\.com\//i.test(url) ? { url } : { why: text(answer?.why) }
}
