import { expect, it } from 'vitest'
import { fileOfRequest } from './requestFile'

it('names the research after the request', () => {
  expect(fileOfRequest({ id: 'I-1', title: 'Show the reason (on PDF)!', research: 'Do it.' })).toEqual({ name: 'I-1-show-the-reason-on-pdf.md', text: '# Show the reason (on PDF)!\n\nDo it.\n' })
})
