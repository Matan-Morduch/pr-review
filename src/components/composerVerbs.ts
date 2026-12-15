export type ComposerVerb = 'ask' | 'add' | 'send' | 'btw'

export interface ComposerVerbs {
  buttons: ComposerVerb[]
  primary: ComposerVerb
}

// A chat sends to the session; a box on a line adds to the review, which only exists while the review is open.
export const composerVerbs = ({ ask, add, send, canAdd, running }: { ask: boolean; add: boolean; send: boolean; canAdd: boolean; running: boolean }): ComposerVerbs | null => {
  if (send) return { buttons: ask && running ? ['btw', 'send'] : ['send'], primary: 'send' }
  if (add && canAdd) return { buttons: ask ? ['ask', 'add'] : ['add'], primary: 'add' }
  return ask ? { buttons: ['ask'], primary: 'ask' } : null
}

export const BTW_TITLE = 'Ask on the side without stopping Claude'
