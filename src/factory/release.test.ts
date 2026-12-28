import { describe, expect, it } from 'vitest'
import { cleanFlags, draftOfJob, keyFrom, parsePosted, postPrompt, type ProductionFlag, releaseDraftPrompt, releaseRows, rowLabel, withOpened } from './release'

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const TOKEN = `${b64({ alg: 'HS256' })}.${b64({ email: 'sam@example.com', exp: 2_000_000_000 })}.sig_-1`

describe('the production key you paste', () => {
  it('is read as the bare value, as the cookie, and with its quotes', () => {
    for (const pasted of [TOKEN, ` BoAuthToken=${TOKEN}; `, `"${TOKEN}"`]) expect(keyFrom(pasted)).toEqual({ token: TOKEN, email: 'sam@example.com', until: '2033-05-18T03:33:20.000Z' })
  })
  it('is refused when it is not a login of Backoffice', () => {
    for (const pasted of ['', 'hello', `${TOKEN}\nX: y`, `${b64({})}.${b64({ exp: 1 })}.x`, `a.b.c`, 7, null]) expect(keyFrom(pasted)).toBeNull()
  })
  it('may carry no end date', () => {
    expect(keyFrom(`${b64({})}.${b64({ email: 'a@b.co' })}.x`)?.until).toBeNull()
  })
})

const FLAG: ProductionFlag = { id: 'ff-1', key: 'AD_HOC_RETURN', name: 'Returns', status: 'closed', scope: 'MGMT', owner: 'sam@example.com', businessOverrides: [{ businessId: 'b1', value: true }, { businessId: 'b2', value: false }] }

describe('opening a flag', () => {
  it('changes only the status and who did it', () => {
    expect(withOpened(FLAG, 'kim@example.com')).toEqual({ ...FLAG, status: 'open', updatedBy: 'kim@example.com' })
  })
  it('takes flag names only', () => {
    expect(cleanFlags(['AD_HOC_RETURN', 'AD_HOC_RETURN', '../x', 'lower_case', 5, 'A'])).toEqual(['AD_HOC_RETURN'])
    expect(cleanFlags('AD_HOC_RETURN')).toEqual([])
  })
})

describe('what one click does', () => {
  it('opens the flags first and posts last, so nobody reads about a closed feature', () => {
    expect(releaseRows(['A_FLAG', 'B_FLAG'], true)).toEqual(['flag:A_FLAG', 'flag:B_FLAG', 'post'])
    expect(releaseRows(['A_FLAG'], false)).toEqual(['flag:A_FLAG'])
    expect(releaseRows([], true)).toEqual(['post'])
  })
  it('says each in plain words', () => {
    expect(rowLabel('flag:A_FLAG', '#x', 0)).toBe('Open A_FLAG for everybody in production')
    expect(rowLabel('post', '#product-releases', 3)).toBe('Send one message with 3 pictures to #product-releases')
    expect(rowLabel('post', '#product-releases', 1)).toBe('Send one message with 1 picture to #product-releases')
    expect(rowLabel('post', '#product-releases', 0)).toBe('Send one message to #product-releases')
  })
})

describe('the draft', () => {
  const result = { text: ' **It works** \n', pictures: [{ file: '1-a.png', title: 'The pill' }, { file: '../x.png', title: 'no' }, { file: '1-a.png', title: 'twice' }, { file: 'film.mp4', title: 'a video' }, { title: 'no file' }] }
  it('keeps safe pictures once, and no videos', () => {
    expect(draftOfJob({ id: 'j1', state: 'done', result })).toEqual({ job: 'j1', text: '**It works**', pictures: [{ file: '1-a.png', title: 'The pill' }], note: '' })
  })
  it('is nothing without a text', () => {
    expect(draftOfJob({ id: 'j1', state: 'done', result: { pictures: [] } })).toBeNull()
    expect(draftOfJob({ id: 'j1', state: 'running', result })).toBeNull()
  })
  it('asks for separate pictures of what is new, and sends nothing', () => {
    const prompt = releaseDraftPrompt('ANCR-1', { flags: 'A_FLAG', mediaDir: '~/m/new', media: '~/m/old' }, { limits: 'LIMITS' })
    for (const part of ['ANCR-1', 'A_FLAG', '~/m/new', '~/m/old', 'one new thing', 'Never join pictures', 'Send nothing', 'LIMITS']) expect(prompt).toContain(part)
  })
  it('gets your words when you ask for a change', () => {
    const prompt = releaseDraftPrompt('ANCR-1', { mediaDir: '~/m/new', note: 'Shorter', before: 'Old text' }, { limits: '' })
    expect(prompt).toContain('Shorter')
    expect(prompt).toContain('Old text')
  })
})

describe('the post', () => {
  const prompt = postPrompt({ channel: '#product-releases', text: 'Now live', pictures: [{ path: '/h/a.png', title: 'The pill', bytes: 12 }, { path: '/h/b.png', title: 'The email', bytes: 34 }] })
  it('uploads each picture without sharing it, then sends exactly one message with all the links', () => {
    for (const part of ['/h/a.png', '/h/b.png', '12 bytes', '34 bytes', 'Give no channel_id', 'exactly once', 'Now live']) expect(prompt).toContain(part)
    expect(prompt.indexOf('/h/a.png')).toBeLessThan(prompt.indexOf('/h/b.png'))
  })
  it('has no upload without pictures', () => {
    expect(postPrompt({ channel: '#x', text: 'Now live', pictures: [] })).not.toContain('slack_complete_file_upload')
  })
  it('counts as sent only with a Slack link', () => {
    expect(parsePosted({ sent: 'https://x.slack.com/archives/C1/p1' })).toEqual({ url: 'https://x.slack.com/archives/C1/p1' })
    expect(parsePosted({ sent: null, why: 'no such channel' })).toEqual({ why: 'no such channel' })
    expect(parsePosted({ sent: 'yes' })).toEqual({ why: '' })
    expect(parsePosted(null)).toEqual({ why: '' })
  })
})
