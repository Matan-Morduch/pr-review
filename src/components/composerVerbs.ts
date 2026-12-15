export type ComposerVerb = 'ask' | 'add' | 'send'

export interface ComposerVerbs {
  buttons: ComposerVerb[]
  primary: ComposerVerb
  caption: string | null
}

export const CHAT_CAPTION = 'Ask: a quick answer, changes nothing · Send: Claude acts on it'

// A chat sends to the session; a box on a line adds to the review, which only exists while the review is open.
export const composerVerbs = ({ ask, add, send, canAdd }: { ask: boolean; add: boolean; send: boolean; canAdd: boolean }): ComposerVerbs | null => {
  if (send) return { buttons: ask ? ['ask', 'send'] : ['send'], primary: 'send', caption: ask ? CHAT_CAPTION : null }
  if (add && canAdd) return { buttons: ask ? ['ask', 'add'] : ['add'], primary: 'add', caption: null }
  return ask ? { buttons: ['ask'], primary: 'ask', caption: null } : null
}
