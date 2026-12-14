import type { ClipboardEvent } from 'react'

export const pastedFiles = (event: Pick<ClipboardEvent, 'clipboardData'>): File[] =>
  [...event.clipboardData.items].filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter((file): file is File => file !== null)

// A pasted screenshot is always called image.png, so a second one would replace the first.
export const namedFile = (file: File, index: number, now = new Date()): File =>
  file.name && file.name !== 'image.png' ? file : new File([file], `pasted-${now.toISOString().replace(/[:.]/g, '-')}-${index}.png`, { type: file.type })
